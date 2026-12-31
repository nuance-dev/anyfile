# Where these samples come from

OFL is the SIL Open Font License 1.1. Fonts whose licence reserves their name were left out of the ones cut down or converted here.

## As they were found

| Files | Origin | Licence |
| --- | --- | --- |
| font-awesome.woff, font-awesome.eot | Font Awesome 4.7 | OFL |
| jetbrains-mono.woff2 | JetBrains Mono | OFL |
| BrunoAce.glyphs | googlefonts/Bruno-ace | OFL |
| dseg7.sfd | keshikan/DSEG | OFL |
| star.vfj, deco.vfj | fontlabcom/getgo-fonts | CC0 |
| test.lwfn, source-serif.designspace | test files of fontTools | MIT |
| unit-test-sans.glyphs, unit-test-sans.glyphspackage.zip (their folder, zipped) | test files of glyphsLib | Apache 2.0 |
| helvetiker.typeface.json | examples of three.js; the font is MgOpen Modata, its licence is inside the file | free to use, change and share under another name |
| zallman.pfb | CTAN, initials | LPPL |
| eufb10.pfb, eufb10.afm, eufb10.pfm | CTAN, amsfonts | OFL |
| cmr10.tfm, cmr10.mf | Computer Modern, from CTAN and TeX Live | free to share unchanged |
| cmr10.96pk, cmr10.96gf | Computer Modern, in the test files of monobit | free to share unchanged |
| fixed-4x6 (bdf, otb, both dfont, suit, sfp), fixed.hex, screen-font.cpi, screen-fontnt.cpi, screen-drfont.cpi, screen.f16, fixed-fontx.fnt | the X11 font 4x6, in the test files of monobit | public domain |
| fixed-6x13.fon, fixed-6x13.fnt, x-6x13-binary.png | the X11 font 6x13, in the test files of monobit | public domain |
| univers-gem.fnt | L2UNVB18.FNT, in the test files of monobit | public domain |
| webby.yaff | monobit | MIT |
| minecraft.pf2 | minegrub theme, in the test files of monobit | MIT |
| terminus-28.fnt | Terminus, in the test files of monobit | OFL |

monobit is robhagemans/monobit; its test folder says where each font came from.

## Changed

- fixed-xml.fnt, fixed-json.fnt, fixed-binary.fnt: from the same test files. The name of the picture inside was changed.
- hershey.fon, hershey.chr, hershey.svg: the Hershey letters, free to use, from the same test files. They were not numbered as A to Z, and in the svg they were upside down; both were put right.

## Made for the test with fontTools

Cut down or converted from fonts in google/fonts, all OFL: fraunces.ttf, nabla.ttf, posters.ttc (Bungee Inline, League Gothic, Goudy Bookletter 1911), goudy-bookletter.otf, grenze-gotisch.cff, grenze-gotisch.dfont, grenze-gotisch.ufoz, ampersand.glif, league-gothic.ttx, bungee-inline.t42. eufb10.pfa is eufb10.pfb written as text.

## Made for the test

Written from the published layouts by a separate script that shares no code with the readers.

- From Cozette, MIT: cozette.bdf (fewer letters), cozette.pcf.gz, cozette.psfu.gz, cozette.snf, cozette-rockbox.fnt, cozette-playdate.fnt, cozette.font with cozette/x-13.
- From Bungee Inline, OFL: arcade.fnt with x-arcade.png, sunset-28.
- From Goudy Bookletter 1911, OFL: goudy-40.vlw.
- signal.ttf, signal.otf and signal.otb are original MIT fixtures drawn for Muestro. A pennant and a wedge leave B missing. The OpenType outline font also maps U+1F6A9 to the pennant. In the bitmap font C and D share the wedge. Rebuild with `python3 scripts/fixtures/fonts.py` using fontTools 4.61.1 and check with `node --test scripts/font-glyphs.mjs`.
- Drawn or written for this folder: school.ch8, school-atari.fnt, school.64c, school-small.64c, accents.vf, kern-sample.fea.

The Amiga readers were also tried on an original font, which is not included because it is only free to pass on whole. No original was at hand for snf, vf, c64-charset, atari-charset and spectrum-charset.

## Fetched, not kept here

`node scripts/fetch.mjs fonts` brings two Borland fonts, a large Rockbox font and two colour fonts. See remote.json.
