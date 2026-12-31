`tapered-ink.gdyn` is an original synthetic GIMP paint dynamics preset, licensed
under the repository's MIT license. Each enabled input stores 256 samples over
x = i / 255. Pressure drives opacity (x²) and size (√x), fade drives size
(1 − x), and direction drives angle (x). All other mappings are disabled.

The property layout follows the [GIMP dynamics file format as saved in a preset](https://github.com/GNOME/gimp/blob/master/data/dynamics/Basic/Pressure-Opacity.gdyn).
The [GIMP Dynamics Editor manual](https://docs.gimp.org/3.0/en/gimp-tool-dynamics.html)
describes the mapping matrix and individual curves. No upstream artwork, sample
values or code were copied.
