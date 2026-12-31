# Where these samples come from

Most files here hold one of two recordings made for the test: a short tune (`tune.*`, `music.awb`, `four-tracks.mogg`), written as a small program, and a line spoken by a free speech engine (`voice.*`). They are given to the public domain (CC0), and so is the cover inside `tune.ape`, `tune.wv`, `tune.tta`, `tune.dsf` and `tune.oma`.

Made for the test with a known encoder (FFmpeg 6.1, carta1, carta3, hca.js): `tune.wv`, `tune.tta`, `tune.spx`, `tune.dfpwm`, `tune.aea`, `tune.at3`, `tune.oma` (its header by hand), `tune.au`, `tune.voc`, `tune.sf`, `tune.adx`, `tune.hca`, `tune.ast`, `music.awb` (its box by hand), `four-tracks.mogg` (its header by hand), `voice.gsm`, `voice.g722`, `voice.g726`, `voice.ul`, `voice.al`, `voice.sln`.

Made for the test with a writer that follows the published description of the format, and read back by FFmpeg as a second opinion: `tune.ape`, `tune.shn`, `tune.dsf`, `tune.dff`, `tune.rso`, `tune.8svx`, `tune.maud`, `tune.avr`, `tune.paf`, `tune.pvf`, `tune.sds`, `tune.brstm`, `tune.bcstm`, `tune.bfstm`, `tune.vag`, `tune.adp`, `tune.aud`, `tune.apc`, `voice.sph`, `voice.wve`.

Made for the test in the same way, with no second reader to compare: `tune.qoa`, `tune.smp`, `tune.txw`, `tune.xi`, `tune.sd2`, `tune.snd`, `tune.dsp`, `voice.htk`, `voice.vox`.

| File | From | Licence |
| --- | --- | --- |
| `goldberg.mpc` | Open Goldberg Variations, a cut from the tests of github.com/Borewit/music-metadata | CC0 1.0, stated in the file |
| `voice.amr`, `voice.awb` | `sample_nb.amr` and `sample_wb.amr`, github.com/androidx/media | Apache 2.0 |
| `surround.wem` | `tests/fixtures/reference.wem`, github.com/rabbit-smith/wem, written by Wwise 2013.2 | MIT or Apache 2.0 |
| `tones.bnk` | three files of `tests/data/2ch-reference` of the same project, in a bank made for the test | MIT or Apache 2.0 |

`remote.json` lists files made by the original programs. Their licence is not stated, so they are fetched for tests only and never kept here.
