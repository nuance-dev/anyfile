Both recordings are original synthetic fixtures released under the MIT licence.
They follow the [Open Movement CWA binary specification](https://github.com/openmovementproject/openmovement/blob/master/Docs/ax3/cwa.h).
No measurements or identifiers from a person or a device were used.

- `swing.cwa` models an AX3 with 960 samples at 100 Hz. Eight packets hold
  three sinusoidal acceleration signals with varying frequency and amplitude,
  encoded with signed 10-bit mantissas and a shared exponent.
- `rotation.cwa` models an AX6 with 480 samples at 50 Hz. Twelve packets hold
  signed 16-bit gyroscope and accelerometer triplets. The acceleration scale
  is 8192 counts per g.

Both start at the CWA epoch, with time offsets and word checksums per packet.
