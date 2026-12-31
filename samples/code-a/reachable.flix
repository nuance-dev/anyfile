/// Which stops can I reach by train? Logic inside a functional program.
def reachable(lines: List[(String, String)], start: String): List[String] =
    let stops = inject lines into Line;
    let rules = #{
        Reach(x, y) :- Line(x, y).
        Reach(x, z) :- Reach(x, y), Line(y, z).
    };
    query stops, rules select y from Reach(x, y) where x == start |> Vector.toList

enum Shape {
    case Circle(Int32),
    case Square(Int32)
}

def area(s: Shape): Int32 = match s {
    case Shape.Circle(r) => 3 * (r * r)
    case Shape.Square(w) => w * w
}

def main(): Unit \ IO =
    let lines = ("Porto", "Lisbon") :: ("Lisbon", "Faro") :: Nil;
    println(reachable(lines, "Porto"));
    println(area(Shape.Circle(2)))
