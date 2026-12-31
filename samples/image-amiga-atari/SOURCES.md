# Sources

The NASA photographs in the table were reduced to the colours and screen sizes of each machine. A separate script wrote the files from the published descriptions of each format. The photographs are free of copyright as NASA work.

| Files | Photograph |
| --- | --- |
| blue-marble.* | as17-148-22727, Apollo 17 |
| earthrise.* | as08-14-2383, Apollo 8 |
| moon-footprint.* | as11-40-5877, Apollo 11 |
| crab-nebula.* | PIA03606, NASA, ESA and STScI |
| mystic-mountain.* | PIA15985, NASA, ESA and STScI |
| mars-rover.* | PIA16239, NASA/JPL-Caltech/MSSS |
| saturn.pi2 | PIA17172, NASA/JPL-Caltech/SSI |
| jupiter.*, great-red-spot.neo | PIA22946 and PIA21775, NASA/JPL-Caltech/SwRI/MSSS |
| jupiter-turning.anim | PIA07782, a map of Jupiter, NASA/JPL/SSI, drawn as a globe |
| planets.abk | PIA07782 and as17-148-22727 |

`remote.json` lists files made by the real programs, from the collection at sembiance.com/fileFormatSamples. The collection states no licence for them, so they are fetched for testing only (`node scripts/fetch.mjs image-amiga-atari`) and never kept in the repository. Do not use them in screenshots that get published.

## Only made for the test

`amos-sprites` has no file from the real program here. The real `deskpic`, `print-technik` and `spectrum512-extended` files were tried and open, but are not listed because of what they show.

`colour-key.iff` and `corners.acbm` are original MIT test patterns written directly from the IFF layouts. They use a cycling palette with duplicate reds and a separate one-bit mask, respectively. Both have nonzero row padding.
