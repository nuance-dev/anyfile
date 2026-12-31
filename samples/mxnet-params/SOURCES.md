Both files contain original synthetic arrays released under CC0 1.0. They were
written with Apache MXNet 1.9.1 on CPU using `MXNDArraySave`. No trained
checkpoint or external data was used.

- `classifier-0001.params` contains named float32 weights and biases for two
  fully connected layers. The first weight matrix is 4 × 4 and the second is 2 × 4.
- `unnamed.params` uses NumPy shape semantics and no keys. It contains a
  float16 matrix, an int64 scalar (9007199254740993) and an int8 vector.

The [MXNet serializer](https://github.com/apache/mxnet/blob/1.9.1/src/ndarray/ndarray.cc#L1510-L1588)
defines the array records and [list layout](https://github.com/apache/mxnet/blob/1.9.1/src/ndarray/ndarray.cc#L1737-L1763).
