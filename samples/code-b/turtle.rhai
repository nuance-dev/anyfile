// Moves a turtle along a square spiral
let x = 0.0;
let y = 0.0;
let heading = 0;
let path = [];

fn step(heading, length) {
    switch heading {
        0 => [length, 0.0],
        90 => [0.0, length],
        180 => [-length, 0.0],
        _ => [0.0, -length],
    }
}

for i in 1..=20 {
    let move = step(heading, i * 5.0);
    x += move[0];
    y += move[1];
    heading = (heading + 90) % 360;
    path.push(#{ x: x, y: y, turn: i });
}

path.filter(|p| p.x > 0.0).for_each(|| print(`turn ${this.turn}: ${this.x}, ${this.y}`));
