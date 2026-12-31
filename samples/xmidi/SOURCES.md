Both files are original binary exercises created for this project and released under the MIT license. The layout follows the [Audio Interface Library reference, Extended MIDI IFF structure](https://github.com/Mindwerks/wildmidi/blob/master/docs/formats/XMIFileFormat-AIL.txt#L1740-L1833). No external sequence or sound data is included.

- `intervals.xmi` contains a directory and two sequences. The first has 16 chromatic steps over four held notes of 212 ticks each. The second pairs eight descending steps with drum hits. One pass lasts 12 seconds at 120 ticks per second.
- `controls.xmi` is a directory-free collection with a single automation exercise. The pitch bend at tick 180 follows two additive delay bytes (127 and 53). There are no notes.
