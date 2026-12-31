# Where these come from

Files that begin with `_` or `x-` are the pictures the models ask for.

## Real files

| File | From | Licence |
|---|---|---|
| dog.mdl | LibreQuake 0.09, `progs/dog.mdl` | BSD-3-Clause |
| feudal.bsp | LibreQuake 0.09, `maps/lq_e1m2.bsp`, without the parts only a running game reads (visibility, collision, tree) | BSD-3-Clause |
| freedoom-map06.wad | Freedoom 0.13, MAP06 of `freedoom2.wad` with only the pictures it uses | BSD-3-Clause |
| faerie.md2, man.mdl, manT.mdl, chrome_sphere.mdl, spider.irrmesh, Example.ogex, RealisticTerrain.ter | assimp/assimp, `test/models` | BSD-3-Clause |
| jeep.ms3d, _jeep.jpg | assimp/assimp, `test/models/MS3D/jeep1.ms3d`, with the picture's name changed inside | BSD-3-Clause |
| gate_e2.mdl, .vvd, .dx90.vtx, gate_*.vmt, x-gate_*.vtf | wiremod/wire, `models/beer/wiremod`, with the pictures' names changed in the .vmt | Apache-2.0 |
| smiley.mdx | flowtsohg/mdx-m3-viewer, `clients/example/resources` | MIT |
| fo3_textureslots.nif | niftools/blender_niftools_addon, `todo/old_nifs` | BSD-3-Clause |
| cesium_man.m3d | raysan5/raylib, `examples/models/resources/models/m3d` | MIT, says the file |
| guy.iqm, _guy.png | raysan5/raylib, `examples/models/resources/models/iqm`, with the picture made smaller and its name changed inside | CC0 |
| Level.bsp | JDragan/Q3BspRenderer, `maps` | MIT |

## Real shapes, written again

The creatures and their skins are from LibreQuake 0.09 (BSD-3-Clause). A separate Python script, written from each format's description and sharing nothing with the readers here, put them into other formats:
ogre.md3, ogre-attack.mdl, enforcer.psk, scrag.pmx, knight.pmd, hound.b3d, shambler.s3o, guard.w3d, torch.iqe, knight-swing.smd, fiend.mesh with fiend.material, armour.mesh.xml, ranger.nif, zombie.md5mesh.

## Made for the test

| File | What it is |
|---|---|
| keep.map, keep.vmf | A small castle, as level source |
| keep-halflife.bsp, keep-quake2.bsp, keep-quake3.bsp, keep-source.bsp, _*.wal and the five wall pictures | The same castle with baked sunlight, as each game stores a finished level |
| windmill.rsm, _stone.bmp, _lattice.bmp, _roof.bmp | A windmill in two parts |
| tail.psa, rope.md5anim | Swinging chains of joints |
| little.pk3 | Level.bsp and ogre.md3 with its picture, packed |

## Not in the repository

`remote.json` lists files that are fetched only to test with.
