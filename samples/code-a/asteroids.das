options gen2
require math
require daslib/random

struct Asteroid {
    pos : float2
    vel : float2
    size : float = 40.0
}

var asteroids : array<Asteroid>

def spawn(count : int) {
    var seed = random_seed(42)
    for (i in range(count)) {
        let angle = random_float(seed) * 2.0 * PI
        asteroids |> push(Asteroid(
            pos = float2(random_float(seed), random_float(seed)) * 600.0,
            vel = float2(cos(angle), sin(angle)) * 30.0))
    }
}

def update(dt : float) {
    for (a in asteroids) {
        a.pos += a.vel * dt
        if (a.pos.x > 600.0) { a.pos.x -= 600.0 }
    }
}

[export]
def main {
    spawn(12)
    update(1.0 / 60.0)
    print("{length(asteroids)} asteroids\n")
}
