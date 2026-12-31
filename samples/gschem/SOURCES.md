These are original, hand-drawn gEDA/gaf format 2 files, released under the
repository's MIT licence. They use no external symbol library.

- `filter.sch` is an RC low-pass filter with both components embedded.
  Lepton EDA's netlister connects IN to R1.1, OUT to R1.2 and C1.2, and GND to C1.1.
- `nand.sym` is a two-input NAND gate with numbered and labelled pins.
  It passes `lepton-symcheck`.

Both were also rendered with `lepton-export` 1.9.18. The format reference is
the [Lepton EDA manual](https://lepton-eda.github.io/lepton-manual.html/Object-types.html).
