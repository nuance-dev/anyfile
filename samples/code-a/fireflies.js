// Fireflies that find each other's rhythm.
const canvas = document.querySelector('canvas');
const pen = canvas.getContext('2d');
const COUNT = 200;
const NUDGE = 0.04;

class Firefly {
  constructor() {
    this.x = Math.random() * canvas.width;
    this.y = Math.random() * canvas.height;
    this.phase = Math.random();
    this.glow = 0;
  }

  near = ({ x, y }) => Math.hypot(this.x - x, this.y - y) < 90;

  tick(dt) {
    this.glow *= 0.92;
    this.phase += dt;
    if (this.phase < 1) return false;
    this.phase = 0;
    this.glow = 1;
    return true;
  }
}

const swarm = Array.from({ length: COUNT }, () => new Firefly());
let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  const flashed = swarm.filter((fly) => fly.tick(dt));
  for (const fly of flashed) {
    for (const other of swarm) {
      if (other !== fly && fly.near(other)) other.phase += NUDGE * other.phase;
    }
  }

  pen.fillStyle = '#0b1020';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  for (const { x, y, glow } of swarm) {
    pen.fillStyle = `rgb(255 ${200 + 55 * glow} 90 / ${0.15 + 0.85 * glow})`;
    pen.beginPath();
    pen.arc(x, y, 2 + 4 * glow, 0, Math.PI * 2);
    pen.fill();
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
