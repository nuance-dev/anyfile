Original synthetic Tektronix ISF waveforms, generated for Muestro and released
under its MIT licence. Neither file contains a recorded measurement.

- `ringdown.isf` has 1,000 signed big-endian 16-bit samples at 10 µs intervals.
  The first 100 codes are 256. Starting at sample 100, add
  `round(16000 * exp(-k / 255) * sin(k * pi / 48))` where `k = i - 100`.
  The calibrated baseline is −0.25 V and the oscillation begins at 0 s.
- `triangle.isf` has 256 unsigned 8-bit samples at 1 ms intervals.
  Code `32 + 6 * abs(i % 64 - 32)` gives four periods spanning ±0.96 V,
  with sample 64 at 0 s. Indices start at zero.

References for the [ISF block layout](https://www.tek.com/en/support/faqs/what-format-isf-file),
[integer encodings](https://download.tek.com/manual/071107504.pdf#page=108)
and [point calibration](https://download.tek.com/manual/3-MDO-Oscilloscope-Programmer-Manual-077149800.pdf#page=822).
