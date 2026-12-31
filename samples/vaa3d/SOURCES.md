Original synthetic calibration volumes made for Muestro, released under the
repository's MIT licence. No acquired images or third-party data.

Each file uses the 43-byte [Vaa3D raw image stack header](https://docs.rs/crate/bioformats/latest/source/src/formats/v3draw.rs)
followed by contiguous XYZ volumes, one per channel, with X varying fastest.

- `beads.v3draw` — six spherical shells and their filled centres in separate channels, 80 × 60 × 13, little-endian unsigned 8-bit.
- `rings.v3draw` — concentric fringes with a peak value of 60000 at (16, 12, 2), 32 × 24 × 5, big-endian unsigned 16-bit.
- `dipole.v3draw` — a signed derivative of a Gaussian, 25 × 19 × 3, little-endian 32-bit float.
