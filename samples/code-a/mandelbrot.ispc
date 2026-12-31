// Many pixels at a time, one per lane of the processor.
static inline int steps(float c_re, float c_im, int limit) {
    float z_re = c_re, z_im = c_im;
    int i;
    for (i = 0; i < limit; ++i) {
        if (z_re * z_re + z_im * z_im > 4.0f)
            break;
        float new_re = z_re * z_re - z_im * z_im;
        float new_im = 2.0f * z_re * z_im;
        unmasked {
            z_re = c_re + new_re;
            z_im = c_im + new_im;
        }
    }
    return i;
}

export void mandelbrot(uniform float x0, uniform float y0,
                       uniform float x1, uniform float y1,
                       uniform int width, uniform int height,
                       uniform int limit, uniform int output[]) {
    uniform float dx = (x1 - x0) / width;
    uniform float dy = (y1 - y0) / height;

    for (uniform int j = 0; j < height; j++) {
        foreach (i = 0 ... width) {
            float x = x0 + i * dx;
            float y = y0 + j * dy;
            output[j * width + i] = steps(x, y, limit);
        }
    }
}
