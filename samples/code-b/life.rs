use std::{collections::HashSet, fmt, thread, time::Duration};

type Cell = (i32, i32);

#[derive(Clone, Default)]
struct Life {
    alive: HashSet<Cell>,
}

impl Life {
    fn parse(pattern: &str) -> Self {
        let alive = pattern
            .lines()
            .enumerate()
            .flat_map(|(y, line)| {
                line.char_indices().filter(|&(_, c)| c == '#').map(move |(x, _)| (x as i32, y as i32))
            })
            .collect();
        Life { alive }
    }

    fn neighbours((x, y): Cell) -> impl Iterator<Item = Cell> {
        (-1..=1)
            .flat_map(move |dy| (-1..=1).map(move |dx| (x + dx, y + dy)))
            .filter(move |&c| c != (x, y))
    }

    fn step(&self) -> Self {
        let around: HashSet<Cell> = self.alive.iter().copied().flat_map(Self::neighbours).chain(self.alive.iter().copied()).collect();
        let alive = around
            .into_iter()
            .filter(|&c| {
                let n = Self::neighbours(c).filter(|k| self.alive.contains(k)).count();
                n == 3 || n == 2 && self.alive.contains(&c)
            })
            .collect();
        Life { alive }
    }
}

impl fmt::Display for Life {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for y in -2..18 {
            let row: String = (-2..38).map(|x| if self.alive.contains(&(x, y)) { "██" } else { "  " }).collect();
            writeln!(f, "{}", row.trim_end())?;
        }
        Ok(())
    }
}

fn main() {
    let mut life = Life::parse(".#.\n..#\n###");
    for generation in 0..60 {
        print!("\x1b[2J\x1b[H{life}generation {generation}\n");
        thread::sleep(Duration::from_millis(80));
        life = life.step();
    }
}
