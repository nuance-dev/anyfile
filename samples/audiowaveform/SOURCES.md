Original synthetic peak envelopes made for Muestro under MIT, following the
[BBC audiowaveform data format](https://github.com/bbc/audiowaveform/blob/master/doc/DataFormat.md).
No recordings, music, or third-party implementation code were used.

- `echoes.dat` is v2 binary with two staggered channels of decaying noise peaks,
  640 signed 16-bit pairs per channel and 750 samples per pair at 48 kHz.
- `bursts.json` is v1 mono JSON with 256 signed 8-bit pairs,
  125 samples per pair at 8 kHz.
