import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.List;
import java.util.Random;

/** Digs a maze and prints it. */
public final class Maze {

    private enum Way {
        NORTH(0, -1), EAST(1, 0), SOUTH(0, 1), WEST(-1, 0);

        final int dx, dy;

        Way(int dx, int dy) {
            this.dx = dx;
            this.dy = dy;
        }
    }

    private record Cell(int x, int y) {
        Cell go(Way way, int steps) {
            return new Cell(x + way.dx * steps, y + way.dy * steps);
        }
    }

    private final boolean[][] open;

    public Maze(int width, int height, long seed) {
        open = new boolean[height * 2 + 1][width * 2 + 1];
        dig(new Random(seed));
    }

    private void dig(Random random) {
        Deque<Cell> path = new ArrayDeque<>();
        path.push(new Cell(1, 1));
        open[1][1] = true;

        while (!path.isEmpty()) {
            Cell here = path.peek();
            List<Way> ways = new ArrayList<>(List.of(Way.values()));
            ways.removeIf(way -> !isWall(here.go(way, 2)));
            if (ways.isEmpty()) {
                path.pop();
                continue;
            }
            Collections.shuffle(ways, random);
            for (int step = 1; step <= 2; step++) {
                Cell next = here.go(ways.get(0), step);
                open[next.y()][next.x()] = true;
            }
            path.push(here.go(ways.get(0), 2));
        }
    }

    private boolean isWall(Cell c) {
        return c.y() > 0 && c.y() < open.length && c.x() > 0 && c.x() < open[0].length && !open[c.y()][c.x()];
    }

    @Override
    public String toString() {
        StringBuilder out = new StringBuilder();
        for (boolean[] row : open) {
            for (boolean free : row) out.append(free ? "  " : "██");
            out.append('\n');
        }
        return out.toString();
    }

    public static void main(String[] args) {
        System.out.print(new Maze(20, 10, System.nanoTime()));
    }
}
