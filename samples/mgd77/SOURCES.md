Both data files are original synthetic surveys released under the MIT license.
They use the data records in NOAA's [Marine Geophysical Data Exchange Format](https://www.ncei.noaa.gov/sites/default/files/2022-01/mgd77.pdf).
The separate survey documentation headers are omitted.

- `traverse.m77t` uses section IV, with a column heading, two passes, one navigation-only fix and a first-sensor magnetic field.
- `slope.mgd77` uses section VI, with 120-character type 5 records, observed gravity, a line ID and nines for missing fields.

Both use correction code 97 and two-way travel times for 1500 m/s.
