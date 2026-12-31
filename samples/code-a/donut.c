/* A donut that turns in the terminal. */
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#define W 80
#define H 22

static void draw(float a, float b) {
    char out[W * H];
    float depth[W * H] = {0};
    memset(out, ' ', sizeof out);

    for (float ring = 0; ring < 6.28f; ring += 0.07f)
        for (float turn = 0; turn < 6.28f; turn += 0.02f) {
            float h = cosf(ring) + 2;
            float z = 1 / (sinf(turn) * h * sinf(a) + sinf(ring) * cosf(a) + 5);
            float t = sinf(turn) * h * cosf(a) - sinf(ring) * sinf(a);
            int x = (int)(40 + 30 * z * (cosf(turn) * h * cosf(b) - t * sinf(b)));
            int y = (int)(12 + 15 * z * (cosf(turn) * h * sinf(b) + t * cosf(b)));
            int light = (int)(8 * ((sinf(ring) * sinf(a) - sinf(turn) * cosf(ring) * cosf(a)) * cosf(b)
                                   - sinf(turn) * cosf(ring) * sinf(a) - sinf(ring) * cosf(a)
                                   - cosf(turn) * cosf(ring) * sinf(b)));
            int at = x + W * y;
            if (y > 0 && y < H && x > 0 && x < W && z > depth[at]) {
                depth[at] = z;
                out[at] = ".,-~:;=!*#$@"[light > 0 ? light : 0];
            }
        }

    printf("\x1b[H");
    for (int i = 0; i < W * H; i++)
        putchar(i % W ? out[i] : '\n');
}

int main(void) {
    printf("\x1b[2J");
    for (float a = 0, b = 0;; a += 0.04f, b += 0.02f) {
        draw(a, b);
        fflush(stdout);
        usleep(30000);
    }
}
