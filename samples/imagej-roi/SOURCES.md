# ImageJ regions of interest

Both samples are original synthetic selections released under the repository's
MIT licence. No microscopy image or other source media was used.

- `leaf.roi` is a closed, 28-vertex leaf silhouette with integer offsets.
- `ridge.roi` is an open, 12-vertex profile with absolute subpixel coordinates.

The coordinates were drawn by hand and saved with
[roifile](https://pypi.org/project/roifile/) 2026.11.6 using
`ImagejRoi.frompoints`, setting `roitype` to `POLYGON` and `POLYLINE`
respectively. Both were read back and checked against the original points.
The [ImageJ ROI header documentation](https://wsr.imagej.net/ij/developer/api2/ij/ij/io/RoiDecoder.html)
describes the binary layout.
