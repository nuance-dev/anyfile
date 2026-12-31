Both fixtures are original, hand-written Apache JMeter listener logs released under
the MIT licence of this repository. They follow the [CSV and XML log formats in
the Apache JMeter manual](https://jmeter.apache.org/usermanual/listeners.html#csvlogformat).

- `catalog.jtl` has three top-level records and two nested HTTP requests. A stock assertion fails despite an HTTP 200 response.
- `search.jtl` has four CSV records, including a failed request followed by a successful retry, a quoted label and an escaped failure message.
