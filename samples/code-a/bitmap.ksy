meta:
  id: tiny_bitmap
  title: A very small picture format
  file-extension: tbm
  license: CC0-1.0
  endian: le
seq:
  - id: magic
    contents: 'TBM1'
  - id: width
    type: u2
  - id: height
    type: u2
  - id: kind
    type: u1
    enum: kinds
  - id: rows
    type: row
    repeat: expr
    repeat-expr: height
types:
  row:
    seq:
      - id: pixels
        size: _root.width * _root.bytes_per_pixel
instances:
  bytes_per_pixel:
    value: 'kind == kinds::grey ? 1 : 3'
enums:
  kinds:
    0: grey
    1: colour
