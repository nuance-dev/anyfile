# Where these come from

## Real files

| File | From | Licence |
|---|---|---|
| bc6h.dds, bc7-argb-8bpp_MipMaps-1.dds, palette.dds, blp1_jpeg.blp, blp2_raw.blp, blp2_dxt1a.blp, hopper.wal, ftex_dxt1.ftc | python-pillow/Pillow, `Tests/images` (the portrait is a US Navy photo, public domain) | MIT-CMU |
| meadow-cube.dds, pvrtc4.pvr | SpartanJ/SOIL2, `bin` | MIT-0 |
| orient_up_metadata.ktx, astc_8x8_unorm_array_7.ktx, kodim17_blze.ktx2, Desk_small_zstd_15.ktx2, color_grid_uastc_zstd_5.ktx2 | KhronosGroup/KTX-Software test images | Apache-2.0 |
| testcard.basis | floooh/sokol-samples | MIT |
| conveyor.crn | nothings/obbg | public domain |
| ferris-unity.crn | storytold/craft-anything, `crates/testkit/fixtures/unity_crunch` | MIT or Apache-2.0 |
| starfall2.vtf | thegrb93/StarfallEx | BSD |
| cat.xnb | CartBlanche/MonoGame-Samples | MIT |
| Explosion.xnb, Default.xnb | MonoGame/MonoGame tests | Ms-PL |
| icon.png.stex | CaptainProton42/DynamicWaterDemo | MIT |
| icon.svg.ctex | godotengine/godot, Android test assets | MIT |
| ball16c.tim | Lameguy64/PSn00bSDK examples | MPL-2.0 |
| toonex.bti | LagoLunatic/GCFT | MIT |
| logo.bclim | azahar-emu/ArticBaseServer | MIT |
| fade.edds | EveronLife/EveronLife | MIT |

## Repacked

| File | What it is |
|---|---|
| lava.astc | The first layer of astc_8x8_unorm_array_7.ktx, with an .astc header in front |
| statue.pkm | A cut-out of kodim17_blze.ktx2, turned into ETC1 by the Basis Universal transcoder, with a .pkm header in front |

## Made for the test

No free real file was found for these. Each was written from the public description of the format by a separate encoder that shares no code with the reader.

pictures.tpl, cat.gvr, planet.tex0, rocket.bti, cat.pvr, menu.ctpk, gem.t3x, rocket.xtx, trio.bntx, pair.xpr, cat.tim, coffee.tm2, planet.gim, cat.gxt, hubble.gnf, ruby.ctxr, props.txd, brick.mip, brick-quake.mip, coffee.lmp, coin.spr, brick.m8, planet.m32, rocket.ozj, planet.ozt, rocket_co.paa, cat.edds

The photos in them (cat, coffee, rocket, brick, deep space) are the scikit-image example pictures, CC0 or public domain (NASA for deep space). The planets, gems and coin were drawn for this.

## Mipmap regression samples

Original patterns and encodings made for this repository, MIT. Run
`node --test scripts/texture-mips.mjs` to compare the decoded pixels.

- `pitch-mips.dds`, `right-origin.ktx` and `lower-right.ktx2` show red, green,
  blue over cyan, magenta, yellow. Each has a grey 1 × 1 mip. The DDS has
  padded BGR rows. The KTX has padded RGB rows and an unrelated note containing
  `T=u`. The KTX2 stores the smaller mip first and starts the base at bottom right.
- `array-mips.dds` has two 8 × 4 BC1 layers, red/green and blue/yellow. Each
  layer is followed by white 4 × 2, 2 × 1 and 1 × 1 mips.
