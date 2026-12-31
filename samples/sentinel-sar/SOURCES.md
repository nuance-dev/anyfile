# Sentinel-1 SAR

Both files are original, synthetic metadata examples released under the repository's MIT license.
They describe the same fictional ascending IW GRD scene across the antimeridian.
They contain only the metadata sections needed for the example, with no measurement files.

- `manifest.safe` contains the XFDU descriptive objects, including a SAFE measurement frame with four EPSG:4326 latitude,longitude pairs.
- `iw-vv.xml` contains a Level-1 annotation header and a 3 × 3 geolocation grid. The four outer grid points match the manifest corners.

Reference: [Sentinel-1 Product Specification, S1-RS-MDA-52-7441](https://sentiwiki.copernicus.eu/web/s1-documents), manifest and Level-1 product annotation sections.
