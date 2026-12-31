Both files are original synthetic Winamp EQ v1.1 data under the repository's
MIT licence. They contain no audio, bundled presets or plug-in data.

- `evening.eqf` contains one preset, with a lower preamp and a midrange dip.
- `contrasts.q1` contains two presets. The first sets the preamp to minimum
  and 60 Hz to maximum. The second reverses the emphasis.

The [Webamp EQF documentation](https://www.npmjs.com/package/winamp-eqf)
describes the signature, record layout, classic frequencies and slider scale.
After the 31-byte signature each record has a 257-byte NUL-terminated name
field followed by ten bytes in ascending band order and one preamp byte.
The displayed step is 64 minus the stored byte. The format does not specify
a character set or a filter response.
