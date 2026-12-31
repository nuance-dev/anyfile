# Samples

Original test plan (CC0): `canopy.dxf` and `canopy.dxb`. Six tilted panels on a 17 by 14 site in US survey yards. The DXF repeats one 3D face around an offset block base, with a quarter turn, unequal scales and a downward extrusion axis. The DXB independently traces the perimeter at two ticks per unit and the panel outlines at four. Run `node --test scripts/dxf.test.mjs` to compare them.

Made for the test, by a script, public domain (CC0): `small-house.*` (one plan as DXF text, DXF binary, DXB, SLD, DGN, DWF and DWFx, and its CTB and STB pens), `symbols.slb`, `symbols.cel`, `symbols.shp`, `symbols.shx`, `office.lin`, `office.pat`.

Hershey letters, whose data may be used and shared freely when its source is named: `hershey-script-complex.jhf` (from https://github.com/kamalmostafa/hershey-fonts), and `hershey-script.shx`, `hershey-gothic-unicode.shx`, `hershey-futura.lff`, converted from it for the test. The Hershey Fonts were originally created by Dr. A. V. Hershey while working at the U. S. National Bureau of Standards. The format of the font data was originally created by James Hurt, Cognition, Inc.

| File | From | Licence |
| --- | --- | --- |
| `hatches_1.dxf`, `dimension_in_nested_blocks.dxf`, `viewport_frozen_layers.dxf`, `mtext_complex_inline_codes.dxf` | https://github.com/mozman/ezdxf `examples_dxf/` | MIT |
| `smalltest.dgn` | https://github.com/OSGeo/gdal `autotest/ogr/data/dgn/` | MIT |
| `geometry.jww`, `geometry.jws`, `blocks.jws` | https://github.com/neka-nat/ezjww `jws_samples/` | MIT |
| `test-lines.jwc` | the same, `jwc_samples/generated/r080.jwc` | MIT |
| `symbol.jwk` | the same, `jwk_samples/native/m01.jwk` | MIT |

`remote.json` names bigger drawings, and drawings whose licence is not stated. Those are fetched for testing and never committed.

Names, folders and addresses of the people who saved these files were blanked in these copies.
