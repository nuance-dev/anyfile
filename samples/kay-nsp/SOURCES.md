# Kay Computerized Speech Lab recordings

Both files are original synthetic test signals released under the repository's MIT license. No voice recordings or other media were used.

The files follow the [CSL NSP format description](https://www-mmsp.ece.mcgill.ca/Documents/AudioFormats/CSL/CSL.html). Both use 8 kHz signed 16-bit little-endian PCM, a 32-byte HEDR with a fixed test date, and a NOTE before the signal. The test tones have squared sine envelopes.

- `sweep.nsp` contains 10,400 mono frames in SDA_. A rising frequency sweep is followed by a shorter falling sweep. The odd-length note exercises chunk padding.
- `alternating.nsp` contains 5,440 interleaved frames in SDAB. A 500 Hz pulse in channel A precedes an 800 Hz pulse in channel B.
