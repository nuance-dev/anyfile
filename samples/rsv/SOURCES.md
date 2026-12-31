Both files are original synthetic examples released under the project's MIT
license. They were written from the [RSV specification](https://github.com/Stenway/RSV-Specification)
using UTF-8 strings or a single FE byte for null, FF after each value and FD
after each row.

- `ferry.rsv` contains a fictional timetable with zero-padded trip IDs.
- `values.rsv` includes uneven rows, an empty row, a newline, tab, null, empty
  string, literal “null”, leading U+FEFF, embedded NUL and multibyte text.
