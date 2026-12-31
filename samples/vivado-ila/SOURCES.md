`handshake.csv` is an original synthetic Vivado ILA CSV export, released under
the repository's MIT licence. Two 16-sample windows show the same six bytes
sent with different stalls. A transfer occurs when valid and ready are both
high. The counter advances on the following sample. Both triggers are at
sample 4. No device, design files or measurement data were used.

Format references: AMD's [write_hw_ila_data](https://docs.amd.com/r/2021.1-English/ug835-vivado-tcl-commands/write_hw_ila_data),
[ILA sample axes](https://docs.amd.com/r/2022.2-English/ug908-vivado-programming-debugging/Example-of-Bus-Plot-Creation)
and [ChipScoPy CSV layout](https://xilinx.github.io/chipscopy/2022.1/_modules/chipscopy/api/ila/ila_waveform.html).
