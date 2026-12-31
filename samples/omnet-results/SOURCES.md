Both files are original, hand-written synthetic examples released under CC0 1.0.
They follow the [OMNeT++ Simulation Manual, Result File Formats](https://doc.omnetpp.org/manual/appendix-result-file-formats).

- `buffer.sca` compares two buffer sizes. Each run accounts for 20 arrivals, with waiting times grouped into millisecond bins for the accepted packets.
- `relay.vec` records two queue lengths in a separate experiment. The inlet includes event numbers and the outlet records time and value only. Each queue holds its last value until the next change.
