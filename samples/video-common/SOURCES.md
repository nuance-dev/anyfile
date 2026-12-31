# Sources

Every film here except lake.braw and eight-steps.webm is a few seconds of one of two trailers, cut and rewritten in the format its name says with FFmpeg 6.1.

- "Big Buck Bunny" trailer, (c) Blender Foundation, www.bigbuckbunny.org, CC BY 3.0. https://download.blender.org/peach/trailer/trailer_720p.mov
- "Sintel" trailer, (c) Blender Foundation, www.sintel.org, CC BY 3.0. https://download.blender.org/durian/trailer/sintel_trailer-720p.mp4

From Sintel: ruins.gxf, desert.rm, desert.wtv, dragon.ivf, dunes.mkv, evening.h265, flight.f4v, gate.dav, hls/, sky.m4v, sunset.ts, television.dvr-ms, wings.vob. All others but lake.braw and eight-steps.webm are from Big Buck Bunny.

No common program writes three of the wrappers, so they were made for the test from their descriptions: avseq01.dat (Video CD sectors), clearing.ogm (Ogg Media headers), gate.dav (DHAV frames). television.dvr-ms is an ordinary ASF recording with MPEG-2 inside, not one made by Windows.

lake.braw is ours and public domain (CC0): a lake drawn by a formula, packed the way a Pocket Cinema Camera 6K packs its frames. The reader was also tried on films from real cameras (6K Pocket, URSA 12K) that Blackmagic lets anyone download but not pass on.

Files in remote.json come from the FFmpeg test collections. Their licences are not stated, so they are only fetched for tests. VC-1, Dirac, NSV and PVA have no sample here, only there.

eight-steps.webm is an original public domain (CC0) test clip. A white square moves one place to the right on each of eight frames. The 96 × 72 coded pixels have a 4:3 pixel aspect ratio, so the picture is 128 × 72 on screen. No external footage or audio. Reproduce with FFmpeg 7.1.5 and libvpx:

```sh
ffmpeg -f lavfi -i "nullsrc=s=96x72:r=8,geq=lum='if(between(X,12*N,12*N+11)*between(Y,28,43),235,32)':cb=128:cr=128,setsar=4/3" -frames:v 8 -c:v libvpx -threads 1 -flags:v +bitexact -fflags +bitexact -g 8 -an eight-steps.webm
```
