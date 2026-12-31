`beacon.pdv` is an original 400 × 240 monochrome lighthouse animation created
for Muestro and released under the MIT licence. All 32 frames were drawn
programmatically with geometric shapes. The two-second loop runs at 16 fps.
Frames 1 and 17 are zlib-compressed key pictures. The remaining frames store
the zlib-compressed XOR against the preceding picture. No external assets
were used.

Format references include the [PDV layout](https://github.com/cranksters/playdate-reverse-engineering/blob/main/formats/pdv.md)
and the [Playdate developer forum's description of combined frames](https://devforum.play.date/t/video-encoder-work-in-progress-mac-only/1390/15).
