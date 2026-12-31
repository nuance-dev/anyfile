from complex import ComplexSIMD
from math import iota

alias width = 96
alias height = 32
alias max_iter = 200


fn mandelbrot_kernel(cx: Float64, cy: Float64) -> Int:
    var x: Float64 = 0
    var y: Float64 = 0
    for i in range(max_iter):
        if x * x + y * y > 4:
            return i
        var t = x * x - y * y + cx
        y = 2 * x * y + cy
        x = t
    return max_iter


fn main():
    for row in range(height):
        var line = String()
        for col in range(width):
            var cx = -2.2 + 3.2 * Float64(col) / width
            var cy = -1.2 + 2.4 * Float64(row) / height
            line += "#" if mandelbrot_kernel(cx, cy) == max_iter else "."
        print(line)
