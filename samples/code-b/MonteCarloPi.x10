import x10.util.Random;

/** Estimates pi by throwing darts in many places at once */
public class MonteCarloPi {
    public static def main(args: Rail[String]) {
        val N = args.size > 0 ? Long.parse(args(0)) : 10000000;
        val result = GlobalCell.make[Double](0);

        finish for (p in Place.places()) at (p) async {
            val r = new Random(here.id);
            var hits: Double = 0;
            for (1..(N / Place.numPlaces())) {
                val x = r.nextDouble();
                val y = r.nextDouble();
                if (x * x + y * y <= 1.0) hits++;
            }
            val myHits = hits;
            at (result.home) async atomic { result()() += myHits; }
        }

        Console.OUT.println("Pi is about " + 4.0 * result()() / N);
    }
}
