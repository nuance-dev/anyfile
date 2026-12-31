Both fixtures are original synthetic data released under the repository's MIT licence.
They follow the [rtptools binary dump layout](https://www.cs.columbia.edu/~hgs/research/IRT/software/rtptools/)
and [RFC 3550](https://www.rfc-editor.org/rfc/rfc3550.html) sections 5 and 6.
The address is from TEST-NET-1. No live traffic or media was recorded.

- `reports.rtpdump` contains four RTP packets with zero-filled test data at 20 ms intervals,
  rolling from sequence 65535 to 0, then compound sender and receiver reports with
  synthetic source descriptions. The receiver reports zero loss and three ticks of jitter.
- `partial.rtp` has one packet with a contributing source, a one-word header extension,
  eight test bytes and four padding bytes, then two header-only records. The final
  packet's padding count is unavailable, so its payload size must remain blank.
