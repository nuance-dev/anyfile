# Samples of 3D models and prints

Bigger files, and files whose licence is not stated or not free enough, are in remote.json.

## From other projects

| File | From | Licence |
| --- | --- | --- |
| disk-ascii.stl, rook.amf, house.wrl | three.js examples (models/stl/ascii/slotted_disk.stl, models/amf/rook.amf, models/vrml/house.wrl) | MIT |
| benchy.gcode.gz | three.js examples (models/gcode/benchy.gcode), packed with gzip | MIT |
| joint.off | trimesh (models/ballA.off) | MIT |
| chain.3mf, logo-ball.3mf | 3MF Consortium, 3mf-samples (examples/material/dodeca_chain_loop_color.3mf, sphere_logo.3mf) | BSD-2-Clause |
| spot.obj, _spot.png | Spot, from the 3D model repository of Keenan Crane, with shorter numbers | Public domain |

## Made for the test

Written from the public description of each format, not saved by the program it belongs to. Free to use (CC0).

- Models: ring-coloured.stl, spot.mtl, paint-box.mtl, knot.ply, football.off, vase.gts, wreath.ctm, wreath-mg1.ctm, balls.amf, painted-ball.3mf
- Scenes: train.wrl (VRML 1), flower.wrz (VRML 2, packed), lamp.x3dv, island.x3d, boat.iv
- fold.x3d and fold.wrl: original hand-written folded cards, with normals indexed by corner and by face respectively. Run `node --test scripts/mesh.test.mjs` to check their geometry.
- Filament prints: lamp.gcode, shade.bgcode, cup.ufp, bowl.gx, pen-holder.makerbot, star-box.x3g, stripes.gcode.3mf
- Milling: plate.nc
- Resin prints: gyroid.ctb, vase.cbddlp, knot.phz, heart.fdg, rook.pwmo, gear.pws, lattice.goo, dice.lgs, tower.sl1, honeycomb.cws, star.zcodex
- Layers as outlines: collar.cli, impeller.slc
