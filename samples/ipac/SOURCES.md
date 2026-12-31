Both files are original test data for Muestro, released under the MIT license.
They describe synthetic targets, not measured observations. Both were read
back with Astropy 8.0.3 using `ascii.ipac`.

- `pointings.tbl` is a nine-tile pointing plan across the 0° meridian.
  Written with Astropy, with trailing padding removed. The central tile's
  exposure is masked with the declared `-999` sentinel.
- `targets.ipac` is a hand-built two-header catalog with abbreviated types,
  long integer IDs and multiword names.

Format reference: [IRSA IPAC Table Format 1.2](https://irsa.ipac.caltech.edu/applications/DDGEN/Doc/ipac_tbl.html).
