# Sources

The recordings are free of rights. Each was cut short and saved again with FFmpeg 6.1 in the format it stands for.

| File | From | Licence |
| --- | --- | --- |
| aria.*, aria-lossless.caf, aria-surround.ac3 | The Open Goldberg Variations, Aria, played by Kimiko Ishizaka (archive.org, The_Open_Goldberg_Variations-11823). The surround copy was spread over six channels by us | CC0-1.0 |
| rag.*, rag-*.* | Maple Leaf Rag by Scott Joplin, played by Zachary Brewster-Geisz (archive.org, MapleLeafRag). The surround copies were spread over six channels by us | Public domain |
| rag.mp1 | The same rag, written as layer 1 by a small encoder made for the test from the standard. FFmpeg plays it the same way | Public domain |
| one-small-step*.* | NASA, historical sounds, smallStep ringtone (nasa.gov) | Public domain (NASA) |
| alice-songs.m4b | Openings of four songs from Songs from Alice in Wonderland and Through the Looking-Glass, LibriVox, with its cover | Public domain |

Covers: Woman at the Piano by Pierre-Auguste Renoir and Autumn Maples with Poem Slips by Tosa Mitsuoki, both Art Institute of Chicago, CC0-1.0. The Moon and Earth picture is NASA AS08-14-2383, public domain.

Fetched only for tests: the whole Alice audiobook as LibriVox made it, public domain.

`impulses.flac` is an original nonmusical test signal (MIT). The first four left/right
pairs are (-32768, 0), (0, 32767), (8192, -16384), (-1, 1), followed by twelve
silent pairs. Encode the signed little-endian 16-bit samples with
`ffmpeg -f s16le -ar 44100 -ac 2 -i signal.s16le -compression_level 0 -metadata_header_padding 0 -bitexact impulses.flac`.
