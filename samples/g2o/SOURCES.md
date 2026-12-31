Both files are original synthetic examples, released under the MIT license.
The planar loop includes a cross-link and a fixed pose. The spatial steps
include a quarter turn. No sensor logs or third-party datasets were used.

Record layouts follow the [Ceres g2o reader documentation](https://github.com/ceres-solver/ceres-solver/blob/master/examples/slam/common/read_g2o.h).
The [g2o graph reader](https://github.com/RainerKuemmerle/g2o/blob/master/g2o/core/optimizable_graph.cpp)
documents FIX records. The viewer supports SE2 or SE3:QUAT pose graphs
with explicit constraints, without optimizing or interpolating the poses.
