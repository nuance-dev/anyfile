# Samples of the sky and the earth

Bigger files, and files whose licence is not stated, are in remote.json.

## Real recordings, as published or cut shorter

Public domain, US government:

- andromeda-infrared.fits (WISE) and m101-ultraviolet.fits (GALEX): cut out with NASA SkyView. The second is packed with RICE inside the file.
- oldest-light.fits: WMAP nine year map, NASA LAMBDA, averaged to fewer cells.
- hubble-fos.fits, hubble-hrs.fits, iue-spectrum.fits: fits.gsfc.nasa.gov/samples.
- near-planets.vot: NASA Exoplanet Archive.
- gfs-world.grib2: four fields of one NOAA GFS forecast, 30 December 2026.
- KLIX20050829_130035.gz: Hurricane Katrina at landfall, NOAA NEXRAD, the first two sweeps.
- ian-storm-paths.nids, ian-storm-wind.nids, ian-what-falls.nids, ian-wind-profile.nids: Hurricane Ian, NOAA NEXRAD, 28 September 2022.
- airports.metar, airports.taf: aviationweather.gov. flood-warning.cap: api.weather.gov.
- atlantic-2005.hurdat, katrina-2005.atcf: National Hurricane Center.
- tohoku-quakes.quakeml, boulder-magnetic-storm.iaga (every fifth minute): US Geological Survey.
- cape-cod-bay.sgy, cape-cod-bay.su: one line of USGS field activity 1994-007-FA, traces averaged by three, 8 bits; the text header is new. The .su has every second trace.
- oahu-seafloor.all: NOAA ship Okeanos Explorer, EX1001, 11 February 2010, from NCEI. Every tenth ping and every sixth beam.
- golden-colorado.epw: a typical year from NREL, in the form shipped with EnergyPlus, cut shorter.
- N28W018.hgt.gz (every third height, sea set to 0), grand-canyon.*, matterhorn*.*, la-palma.*, teide*.*: heights from the AWS Terrain Tiles (SRTM and other public sources; credit: Mapzen, NASA, USGS). Cut out, then written in each format with GDAL, or by hand for .grass, .flt and .dem.

Other open licences:

- air-ecmwf.grib1, air-ecmwf.grib2: ECMWF open data, CC BY 4.0, every fourth point, packed again with ecCodes.
- raa01-rw_10000-2607231650-dwd---bin.gz: rain radar, Deutscher Wetterdienst, CC BY 4.0.
- german-stations.bufr, amazon-balloons.bufr: messages picked from the weather reports on opendata.dwd.de, CC BY 4.0. The balloons were flown by the Brazilian weather services and passed on worldwide.
- tohoku-in-japan.mseed, tohoku-at-albuquerque.sac, tohoku-at-albuquerque.gse2, tohoku.seed, station.dataless, world-stations.stationxml: Global Seismographic Network (IU), from EarthScope, open data. The .gse2 is written with ObsPy; the wrapping of .seed and the .dataless are made for the test.
- stations.tle: CelesTrak, orbits published by the US Space Force.
- canada-shift.gsb: part of the Canadian NTv2 grid (Natural Resources Canada, from cdn.proj.org, Open Government Licence), written again by hand.
- kennetcook.las: Kennetcook 2, Nova Scotia, from github.com/agilescientific/welly, Apache-2.0, fewer rows. kennetcook.dlis and kennetcook.lis hold the same curves, made for the test from the specifications.

## Made for the test

From the specifications, free to use (CC0):

- jupiter.ser: a film of a public domain picture (NASA PIA02873), moved and blurred frame by frame.
- m101.xisf: the GALEX picture above in another container.
- cone-test.gef, riverside.ags, hammer-blow.sg2, street.dzt, street.dt1 and .hd, street.rd3 and .rad.
- wreck.xtf: an invented sea floor.

## Names built into the reader
- Radar places: NOAA list of NEXRAD stations (public domain).
- Airport names: OurAirports (public domain).
