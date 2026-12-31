# Where these samples come from

Every file here was made for this folder, from pictures that belong to everyone. No file was taken from another collection.

## The pictures

All from Wikimedia Commons, all public domain.

| Picture | Origin |
| --- | --- |
| The Blue Marble, 1972; Earthrise, 1968 | NASA |
| Under the Wave off Kanagawa, about 1831 | Hokusai |
| Girl with a Pearl Earring, about 1665 | Vermeer |
| The Starry Night, 1889 | Van Gogh |
| The Rhinoceros, 1515 | Dürer |
| The Horse in Motion, 1878 | Muybridge |

The pointer, the coat, the window icon, the fax page and the small logos were drawn for this folder. Like the samples, they are free to use under the licence of this repository.

## Written by ordinary programs

- ImageMagick 6.9: wbmp, xbm, xpm, xwd, pbm, pgm, ppm, pam, mtv, miff, sun, sgi, viff, vips, avs, aai, hrz, palm, pdb, rgf, pcx, g3, cal, jbg.
- Pillow 13: bmp, gif, ico, icns, tga, and the pages inside the dcx.
- libtiff, through Pillow: the compressed rows inside g4, cit, jb2 and sff. Their wrappers were made for the test.

## Made for the test

Written from the published layouts by a separate script that shares no code with the readers. Most of these readers were also tried on original files, which are not included because their licences are unknown. No original was at hand for phm, pfm, lbm, otb, mbm and win1.ico.

phm, pfm, dib, cur, ani, xcur, win1.ico, shg, clp, lbm, msp, cut and its pal, otb, nol, ngg, npm, nlm, nsl, qrt, sci, lss, epa, cis.rle, art, cit, jb2, sff, dcx, p7, mrf, icon, raster, mgr, ybm, face, fbm, pzl, pic, mbm, sketch, icn, gro, disk_label, cel and its kcf.

`stripes.lbm` is an original MIT test pattern written directly as two ByteRun1 rows of 321 pixels plus padding. Palette entries 1 and 255 share the same red, and only 255 is transparent.
## Animation regression

- disposal.gif is an original CC0 pattern made for this project with a four-colour palette and literal LZW codes. On a 3 × 2 red field the blue overlay restores the previous frame, then the green strip clears to transparency. The last blue pixel stays below the cleared strip. The four delays are 1, 2, 7 and 13 centiseconds, with one repeat. Check the pixels and playback with `node scripts/check-animation.mjs`.
