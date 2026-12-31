Original analytical test fields for Muestro, MIT licensed. All use a rectangular
mesh with 1 nm spacing, x varying fastest, centred on the z axis. No solver
output or third-party data is included.

- `vortex.omf` — OVF 1.0 text. Unit vectors circulate counterclockwise with
  z component exp(−r²/24) and a multiplier of 800 kA/m.
- `cross.ohf` — OVF 1.0 binary 4. Field (y, x, 0) in A/m, with x decreasing.
- `gradient.obf` — OVF 1.0 binary 8. Flux density (0, 0, (x+y)/100) in
  tesla, with x decreasing.
- `lobes.oef` — OVF 2.0 binary 4. Energy density in J/m³ is
  300 exp(−((|x|−10)² + (y∓x/2)²)/40) for the two successive layers.
- `saddle.ovf` — OVF 2.0 binary 8. The field in tesla is
  (x/100, −y/100, xy/1000).

File layouts follow the NIST OOMMF guide for [OVF 1.0](https://math.nist.gov/oommf/doc/userguide21a4/userguide/OVF_1_0_format.html)
and [OVF 2.0](https://math.nist.gov/oommf/doc/userguide21a4/userguide/OVF_2_0_format.html).
