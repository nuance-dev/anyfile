Both files are original synthetic examples under the repository's MIT licence.
Neither contains instrument captures or device identifiers.

- `lowpass.cti` uses a nonuniform frequency list. For x = f / (10 MHz), the
  two complex responses are S21 = 1 / (1 + jx) and S11 = 1 − S21.
- `delay.cti` uses a linear segment from 1 to 9 MHz. With f in MHz, S21 has
  magnitude −6 − 0.01 f² dB and phase −18 f degrees (50 ns delay).

Layout references from Keysight include the [CITIfile package and keywords](https://helpfiles.keysight.com/csg/N1930xB/FilePrint/CITIfile_Format.htm)
and [trace pair encodings](https://helpfiles.keysight.com/csg/NA520xA/S5_Output/SaveRecall.htm).
