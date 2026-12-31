package particles

import "core:fmt"
import "core:math/linalg"
import "core:math/rand"

Particle :: struct {
	position: [2]f32,
	velocity: [2]f32,
	life:     f32,
}

update :: proc(particles: ^[dynamic]Particle, dt: f32) {
	for i := len(particles) - 1; i >= 0; i -= 1 {
		p := &particles[i]
		p.velocity.y -= 9.81 * dt
		p.position += p.velocity * dt
		p.life -= dt
		if p.life <= 0 do unordered_remove(particles, i)
	}
}

main :: proc() {
	particles: [dynamic]Particle
	defer delete(particles)

	for _ in 0 ..< 100 {
		append(&particles, Particle{velocity = {rand.float32_range(-1, 1), 8}, life = rand.float32()})
	}
	for len(particles) > 0 do update(&particles, 1.0 / 60)
	fmt.println("All gone")
}
