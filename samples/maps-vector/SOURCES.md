# Maps

Everything here is public domain, permissively licensed, or made for the test. The places are real.

Shapes come from three places:

- **Natural Earth** (naturalearthdata.com), public domain: countries, provinces, rivers, lakes, cities.
- **City of San Francisco** open data (data.sfgov.org), PDDL: buildings, streets and parks around Telegraph Hill. The bay is from the US Census Bureau, public domain.
- **US government** works, public domain, named below.

| File | What it is | Made with |
| --- | --- | --- |
| countries.geojson | Countries of the world, coloured by continent. Natural Earth | Python |
| cities.geojsonl, europe.gpkg, france.fgb, italy.gml, norway.kmz, greece.gmt, ireland.jml, portugal.mapml, world.sqlite | Natural Earth | GDAL 3.12 |
| europe.gdb.zip, x-a00000009.gdbtable | Natural Earth. The second is one table out of the first | GDAL 3.12 |
| europe-rivers.shp.zip, x-us-states.shp and its .shx .dbf .prj | Natural Earth | GDAL 3.12 |
| x-spain.tab .map .dat, x-japan.mif .mid | Natural Earth | GDAL 3.12 |
| germany.topojson, brazil.geobuf, danube.polyline | Natural Earth | the Python packages topojson, geobuf and polyline |
| new-zealand.wkt, iceland.wkb, iceland-regions.wkb.hex | Natural Earth | GEOS through Shapely |
| argentina-arcgis.json, crete.gen, uruguay.bna, italy.poly, hawaii.e00 | Natural Earth. Made for the test, written from the descriptions of the formats | Python |
| europe.qgs, europe.qgz, european-lakes.qlr | Made for the test: a project that draws europe.gpkg | by hand |
| eighty-days.kml | Made for the test: the journey in Jules Verne's novel | by hand |
| telegraph-hill.osm .osm.pbf .o5m, streets.osm.opl, streets-overpass.json, edits.osc | San Francisco data in the shape of OpenStreetMap files. No OpenStreetMap data inside. The .pbf and .opl are written by osmium, the others are made for the test | osmium, Python |
| san-francisco.mbtiles, san-francisco.pmtiles, telegraph-hill.mvt | San Francisco data | the Python packages mapbox-vector-tile and pmtiles |
| blue-marble.mbtiles | Blue Marble by NASA, public domain, from gibs.earthdata.nasa.gov | SQLite |
| earthquakes.atom | A week of earthquakes, US Geological Survey, public domain | as published |
| US5MA1SK.000 | Nautical chart off Salem, NOAA, public domain. Not for navigation | as published |
| grid.lyr, hot-spots.lyrx | Esri, solutions-geoprocessing-toolbox, Apache 2.0 | as published |
| web-map.aprx | Esri, developer-support, Apache 2.0. Changed: a user name in a path was replaced | |

Larger ones are listed in remote.json.

Original synthetic regression fixtures, MIT under the repository licence.
- `dateline.geojson` contains two stations and a split transect spanning five degrees across the antimeridian.
- `world-band.wkt` covers all longitudes with a square hole at the origin.
- `datum-shift.mif` uses a custom datum on the WGS 84 ellipsoid, translated 100 metres along the geocentric Y axis.

The malformed cases and additional control geometries in `scripts/check-map-coordinates.mjs` were also written for these tests.
