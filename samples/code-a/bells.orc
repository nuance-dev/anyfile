; Bells made with frequency modulation
sr     = 48000
ksmps  = 32
nchnls = 2
0dbfs  = 1

giSine ftgen 1, 0, 16384, 10, 1
garL   init 0

instr 1
  iamp   = ampdbfs(p4)
  ifreq  = cpspch(p5)
  kindex expon 8, p3, 0.01
  kenv   expsega 0.001, 0.01, iamp, p3 - 0.01, 0.001
  asig   foscili kenv, ifreq, 1, 1.4, kindex, giSine
  aL, aR pan2 asig, p6
         outs aL, aR
  garL   = garL + asig * 0.3
endin

instr 99
  aL, aR reverbsc garL, garL, 0.85, 9000
         outs aL, aR
  garL   = 0
endin
