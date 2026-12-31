# cython: boundscheck=False, wraparound=False, cdivision=True
from libc.math cimport sqrt
cimport numpy as cnp
import numpy as np


cdef inline double dist2(double dx, double dy, double dz) nogil:
    return dx * dx + dy * dy + dz * dz


def step(cnp.ndarray[double, ndim=2] pos, cnp.ndarray[double, ndim=2] vel,
         double[:] mass, double dt=0.01):
    """Moves every body one step under the pull of all the others."""
    cdef Py_ssize_t i, j, n = pos.shape[0]
    cdef double dx, dy, dz, d2, f

    for i in range(n):
        for j in range(n):
            if i == j:
                continue
            dx = pos[j, 0] - pos[i, 0]
            dy = pos[j, 1] - pos[i, 1]
            dz = pos[j, 2] - pos[i, 2]
            d2 = dist2(dx, dy, dz) + 1e-9
            f = mass[j] / (d2 * sqrt(d2)) * dt
            vel[i, 0] += dx * f
            vel[i, 1] += dy * f
            vel[i, 2] += dz * f
    pos += np.asarray(vel) * dt
