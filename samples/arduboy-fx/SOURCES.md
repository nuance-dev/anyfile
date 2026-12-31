# Arduboy FX flash cartridge

`night-sky.bin` is an original Muestro fixture, including the artwork and program.
It is covered by the repository's MIT licence.

The image was built by hand from the [FX slot layout](https://pkg.go.dev/github.com/randomouscrap98/ardugotools/arduboy#FxHeader)
and [Arduboy screen format](https://legacy.asmcbain.net/projects/arduboy/docs/1.1/images).
It has three 128 × 64 monochrome menu screens, each stored in four 256-byte pages
immediately after its header. The header at page 0 introduces Night Sky, page 5
starts the Lights category and page 10 introduces Beacon. Page 16 is erased.

Beacon is a tiny ATmega32U4 LED demo. In its single 256-byte program block at
page 15, the reset vector jumps to byte 172. A polling loop reads button A
(PB4) and mirrors its active-low level to the blue LED (PB5). The preview
uses the lighthouse menu screen and never runs the demo.
