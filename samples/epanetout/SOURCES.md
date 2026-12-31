Both files are original synthetic data under the project's MIT licence.
OWA EPANET 2.2 (engine 20200, via epanet-js 0.9.0) wrote the binaries.
No real network data, coordinates or solver code are included.

- `loop.out` reports four hourly snapshots in L/s. R feeds A and B.
  Bridge is defined from A to B and its flow reverses after the first hour.
- `mean.out` reports time averages in US gal/min. Pump P connects R
  to the junction C, where the flow splits between East and West.
