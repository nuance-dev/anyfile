# SBIG CCD camera samples

Original synthetic monochrome sensor frames created for Muestro and released
under the repository's MIT licence. No photographs or external assets were used.
The star fields use Gaussian point sources over a noise floor.

- `guidestars.st4` contains three bright guide stars on a 192 × 165 grid of
  rectangular pixels. The final 192-byte record holds the exposure and calibration.
- `spiral.st7` contains a simulated two-arm spiral on a 336 × 220 grid. Each row
  starts with a byte count and uses signed differences and escaped absolute samples.
- `ring.st8` contains a simulated elliptical nebula on a 240 × 160 grid of
  uncompressed little-endian 16-bit samples.

Both Type 3 frames use a display background of 1000 and range of 4095 counts.
All three record a 12-second exposure.

The layouts follow Appendix A of the manufacturer's
[CCDUTIL manual](https://diffractionlimited.com/wp-content/uploads/2016/03/ccdutil.pdf)
and [CCDOPS manual](https://cdn.diffractionlimited.com/downloads/legacy/opsman4.pdf).
