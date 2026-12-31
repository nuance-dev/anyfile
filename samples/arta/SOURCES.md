Both fixtures are original synthetic data, released under CC0 1.0. The layouts follow the
[ARTA User Manual](https://www.artalabs.hr/download/ARTA-user-manual.pdf), sections 4.6.1 and 9.14.

- `reflections.pir` (0x0101) contains 2,048 samples at 48 kHz. At offsets 120, 576 and 1164,
  add 400 samples of `A exp(-t/60) cos(πt/12)` starting at t = 0 with A = 0.75, −0.42 and 0.21 respectively.
- `dispersion.dpf` (0x0100) contains seven angular responses from 0° to 90° in 15° steps.
  Frequencies span 250 Hz to 16 kHz at 12 points per octave. Each magnitude in dB is
  `90 - 10 log10(1 + (frequency × sin(angle) / 2000)²)`. The third-octave and octave
  indices select every fourth and twelfth frequency respectively.
