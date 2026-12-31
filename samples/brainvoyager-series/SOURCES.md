Both files are original synthetic phantoms released under CC0 1.0. They contain
only mathematical shapes, with no patient data or external files.

- `pulse.vtc` follows [BrainVoyager VTC version 3](https://support.brainvoyager.net/brainvoyager/automation-development/84-file-formats/348-users-guide-2-3-the-format-of-vtc-files).
  Eight float32 volumes at 1.25-second intervals show a layered ellipsoid with
  a sinusoidally varying inclusion. The left/right flag is neurological.
- `directions.vdw` follows [BrainVoyager VDW version 2](https://support.brainvoyager.net/brainvoyager/automation-development/84-file-formats/349-users-guide-2-3-the-format-of-vdw-files).
  Four unsigned 16-bit volumes show a baseline and three orthogonal gradients.
  A different sphere darkens in each weighted volume. The flag is radiological.

Both store 28 × 18 × 24 voxels in BrainVoyager X, Y, Z order, with the full
series contiguous at each voxel. The reference grid step is 3.
