# EAGLE assembly exports

All five samples are original synthetic files under the MIT license.
They were written by hand or formatted from invented component lists.

- `parts.bom` and `values.bom` describe the same five parts in the fixed-width
  [bom.ulp](https://docs.ditronix.net/code/Eagle/Files/User%20Language%20Programs%20(ulp)/_files/bom.ulp/)
  layouts. The first adds a manufacturer part number column. The second
  groups identical resistors on one line.
- `beacon.mnt` and `beacon.mnb` place those parts on the top and bottom in
  millimetres, following [mountsmd.ulp](https://github.com/plusea/EAGLE/blob/master/ulp/mountsmd.ulp).
  U1 has an empty value.
- `connector.mnt` follows the semicolon-separated
  [mount.ulp](https://docs.ditronix.net/code/Eagle/Files/User%20Language%20Programs%20(ulp)/_files/mount.ulp/)
  layout. Its coordinates are in mils. The file carries no side or package field.
