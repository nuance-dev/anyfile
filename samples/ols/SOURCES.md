# Openbench Logic Sniffer captures

Both fixtures are original synthetic data released under the repository's MIT licence.
They follow the [OLS data file format, version 1.7](https://github.com/jawi/ols/wiki/OLS-data-file-format).

- `exchange.ols` models one four-wire SPI exchange sampled at 1 MHz. D1 goes low at the trigger, sample 8. On the eight rising edges of D0, D2 carries `A5` and D3 carries `3C`, most significant bit first. The final sample number is 87.
- `counter.ols` models a three-bit counter wrapping twice across 16 states, with the bits mapped to D0, D4 and D31. The rate is -1 because the capture only records state numbers.
