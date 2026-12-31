shader_type spatial;
render_mode cull_disabled, diffuse_toon;

uniform sampler2D wind_noise : repeat_enable, filter_linear_mipmap;
uniform vec4 root_colour : source_color = vec4(0.05, 0.2, 0.1, 1.0);
uniform vec4 tip_colour : source_color = vec4(0.55, 0.8, 0.25, 1.0);
uniform float wind_speed : hint_range(0.0, 2.0) = 0.4;
uniform vec3 player;

varying float height;

void vertex() {
	height = 1.0 - UV.y;
	vec3 world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;

	float gust = texture(wind_noise, world.xz * 0.05 + TIME * wind_speed * 0.1).r - 0.5;
	VERTEX.x += gust * height * height;

	vec3 away = world - player;
	float push = 1.0 - smoothstep(0.0, 1.2, length(away));
	VERTEX.xz += normalize(away.xz) * push * height * 0.6;
}

void fragment() {
	ALBEDO = mix(root_colour, tip_colour, height).rgb;
	ROUGHNESS = 0.9;
	if (!FRONT_FACING) {
		NORMAL = -NORMAL;
	}
}
