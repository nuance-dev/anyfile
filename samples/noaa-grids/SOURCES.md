All three grids are original synthetic test data, released under the project's MIT licence. They contain no survey measurements and are unsuitable for coordinate conversions.

- `inlet.gtx` is a big-endian binary NOAA VDatum grid. A sloping sinusoidal surface with a Gaussian peak has an irregular western edge and an interior hole, both encoded with the GTX null value (-88.8888). The 129 × 97 nodes have unequal longitude and latitude spacing.
- `saddle.bin` is a little-endian NGS geoid grid with a synthetic undulating surface on 121 × 91 nodes.
- `slope.bin` is a big-endian NGS grid. At zero-based column x and row y counted from the southwest the height in metres is -30 + x + y/4. The northwest value is -29.5 and the southeast value is -27.

The files were packed with Python's `struct` using the [NOAA VDatum binary grid layout](https://vdatum.noaa.gov/docs/gtx_info.html) and the [NGS GEOID12B specification](https://geodesy.noaa.gov/research/technical-details/USGG2012-GEOID12B-technical-information.pdf#page=11). GDAL's GTX and NGSGEOID drivers independently read the samples.
