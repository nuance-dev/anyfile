struct Boid {
  position: vec2f,
  velocity: vec2f,
}

struct Rules {
  cohesion: f32,
  separation: f32,
  alignment: f32,
  dt: f32,
}

@group(0) @binding(0) var<uniform> rules: Rules;
@group(0) @binding(1) var<storage, read> before: array<Boid>;
@group(0) @binding(2) var<storage, read_write> after: array<Boid>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let count = arrayLength(&before);
  if (id.x >= count) { return; }

  var me = before[id.x];
  var centre = vec2f(0.0);
  var away = vec2f(0.0);
  var heading = vec2f(0.0);
  var near = 0u;

  for (var i = 0u; i < count; i++) {
    if (i == id.x) { continue; }
    let other = before[i];
    let gap = distance(other.position, me.position);
    if (gap < 0.1) {
      centre += other.position;
      heading += other.velocity;
      near++;
    }
    if (gap < 0.025) { away -= other.position - me.position; }
  }

  if (near > 0u) {
    let n = f32(near);
    me.velocity += (centre / n - me.position) * rules.cohesion + heading / n * rules.alignment;
  }
  me.velocity += away * rules.separation;
  me.velocity = normalize(me.velocity) * clamp(length(me.velocity), 0.02, 0.1);
  me.position = fract((me.position + me.velocity * rules.dt) * 0.5 + 0.5) * 2.0 - 1.0;
  after[id.x] = me;
}
