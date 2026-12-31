`front.xmrg` is an original synthetic precipitation grid under the project's MIT licence. Python's struct module packed a 120 × 84 little-endian grid with a 66-byte second header. The login field is blank. The hour, HRAP origin and storm are fictitious.

The grid contains 9,396 covered cells including 3,545 dry cells, with a peak of 41.28 mm. The other 684 cells use −1 for missing coverage.

The layout follows the [NWS XMRG specification](https://www.weather.gov/media/owp/oh/hrl/docs/xmrg.pdf). The [NWS reading notes](https://www.weather.gov/owp/oh_hrl_dmip_2_xmrgformat) and [reference reader](https://hdsc.nws.noaa.gov/pub/hdsc/data/papers/read_xmrg2.c) document byte order and older header sizes.
