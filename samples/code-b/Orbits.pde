// Planets on their orbits. Click to add a moon.
ArrayList<Planet> planets = new ArrayList<Planet>();

void setup() {
  size(640, 640);
  colorMode(HSB, 360, 100, 100);
  for (int i = 1; i <= 6; i++) planets.add(new Planet(i * 48, 6 + i * 2, i * 52));
}

void draw() {
  background(230, 60, 10);
  translate(width / 2, height / 2);
  noStroke();
  fill(45, 90, 100);
  circle(0, 0, 40);
  for (Planet p : planets) p.show();
}

void mousePressed() {
  float r = dist(mouseX, mouseY, width / 2, height / 2);
  planets.add(new Planet(r, 5, random(360)));
}

class Planet {
  float r, d, hue;
  Planet(float r, float d, float hue) { this.r = r; this.d = d; this.hue = hue; }

  void show() {
    float a = frameCount * 2 / pow(r, 0.8);
    noFill(); stroke(hue, 30, 40); circle(0, 0, r * 2);
    noStroke(); fill(hue, 60, 95); circle(cos(a) * r, sin(a) * r, d);
  }
}
