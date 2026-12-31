Both files are original, synthetic survey examples for Muestro, released under
the project's MIT licence. No receiver logs or third-party measurements were used.

- `transect.pos` — a kinematic survey with calendar timestamps, changing fix
  quality and signed covariance terms.
- `station.llh` — a stationary receiver with GPS week and seconds of week.

The field layout follows [RTKLIB 2.4.2, Appendix B.1](https://www.rtklib.com/prog/manual_2.4.2.pdf#page=103).
The [Reach LLH log format](https://community.emlid.com/t/reach-llh-protocol-format/1354/4)
uses the same geographic solution columns.
