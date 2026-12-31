All three textures are original synthetic fixtures made for Muestro, licensed
under the project's MIT license. No game assets or third-party pixels were used.

- `afterglow.3df` — a sunset drawn from gradients, a disc, ridgelines and trees.
  The RGB565 mip chain runs from 128 × 64 to 1 × 1 by averaging adjacent texels.
- `compass.3df` — a 64 × 64 compass rose drawn with polar coordinates. AP88
  stores the edge opacity separately from the index into a 256-entry palette.
- `caustics.3df` — a 64 × 64 repeating wave pattern. The YIQ indices combine
  16 brightness values with two sets of four signed RGB offsets.

Format references include the [TexUS manual](https://users.cg.tuwien.ac.at/wimmer/view3dx/TEXUS.html)
and [3DF colour tables](https://fileformats.org/image/raster/3df/colour-table/).
