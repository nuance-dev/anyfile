Original MIT-licensed fixtures made for Muestro using the [Decent Sampler developer guide](https://decentsampler-developers-guide.readthedocs.io/en/latest/the-groups-element.html).

- `Knocks.dspreset` maps two short noise bursts over three key ranges. Velocity 71 selects felt and 72 selects wood. The two companion WAVs are synthetic mono 16-bit PCM at 22,050 Hz, each 882 frames. Both use Python Random(41) uniform noise scaled by 20,000, with exponential decay over 90 and 45 frames respectively. Felt also uses a one-pole low-pass filter (0.82 feedback). No recordings.
- `Split.dspreset` uses two built-in oscillators in separate groups, split at MIDI key 48. Both use the default velocity range.
