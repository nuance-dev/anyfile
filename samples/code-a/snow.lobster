// Snow falls, and settles where the mouse is not
import std
import vec
import color
import gl

class flake:
    pos:float2
    speed:float

def drift(f:flake, t:float):
    f.pos += float2 { sin(t + f.speed) * 0.3, f.speed }
    if f.pos.y > float(gl.window_size().y):
        f.pos = float2 { rnd_float() * 800.0, 0.0 }

fatal(gl.window("snow", 800, 600))

let flakes = map 500:
    flake { float2 { rnd_float() * 800.0, rnd_float() * 600.0 }, rnd_float() + 0.5 }

while gl.frame() and gl.button("escape") != 1:
    gl.clear(color { 0.05, 0.07, 0.15, 1.0 })
    gl.color(color_white)
    for(flakes) f:
        drift(f, gl.time())
        gl.translate f.pos:
            gl.circle(f.speed * 2.0, 6)
