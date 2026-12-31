#version 330 core
// A small sea: a few sums of sines, lit from the side
in vec2 uv;
out vec4 colour;

uniform float time;
uniform vec3 sun = normalize(vec3(0.6, 0.5, 0.4));

float wave(vec2 p, vec2 dir, float freq, float speed) {
    return exp(sin(dot(p, dir) * freq + time * speed) - 1.0);
}

float sea(vec2 p) {
    float h = 0.0, amp = 1.0, freq = 1.0;
    for (int i = 0; i < 6; i++) {
        float a = float(i) * 2.4;
        h += amp * wave(p, vec2(cos(a), sin(a)), freq, 1.0 + freq * 0.3);
        amp *= 0.6;
        freq *= 1.7;
    }
    return h * 0.3;
}

void main() {
    vec2 p = uv * 8.0;
    const float e = 0.01;
    float h = sea(p);
    vec3 n = normalize(vec3(h - sea(p + vec2(e, 0)), h - sea(p + vec2(0, e)), e * 2.0));

    float diffuse = max(dot(n, sun), 0.0);
    float glint = pow(max(dot(reflect(-sun, n), vec3(0, 0, 1)), 0.0), 60.0);
    vec3 deep = vec3(0.02, 0.12, 0.2), shallow = vec3(0.1, 0.5, 0.55);

    colour = vec4(mix(deep, shallow, h * 0.6) * (0.4 + diffuse) + glint, 1.0);
}
