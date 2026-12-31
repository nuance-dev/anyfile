Both heightfields are original synthetic surfaces released under the repository's MIT licence.
They were encoded from ASCII grids with the [GDAL 3.10.3 HF2 driver](https://gdal.org/en/stable/drivers/raster/hf2.html).
The grids start at an arbitrary origin and represent no real location.

- `caldera.hf2` — a ring of hills and a winding ridge made from Gaussian peaks and sine waves. 173 × 127 cells, 25 m spacing, 32-cell tiles and 0.1 m precision.
- `slope.hfz` — a gzip-compressed 11 × 10 grid. At column x and row y counted from the top left starting at zero, height is 20 − x + 10y metres. 5 m spacing, 8-cell tiles and 0.25 m precision.
