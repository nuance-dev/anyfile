import scala.util.parsing.combinator.*

/** Sums and products of whole numbers */
enum Expr:
  case Num(n: BigInt)
  case Add(a: Expr, b: Expr)
  case Mul(a: Expr, b: Expr)

  def eval: BigInt = this match
    case Num(n)    => n
    case Add(a, b) => a.eval + b.eval
    case Mul(a, b) => a.eval * b.eval

object ExprParser extends RegexParsers:
  import Expr.*

  private def number: Parser[Expr] = """\d+""".r ^^ (s => Num(BigInt(s)))
  private def factor: Parser[Expr] = number | "(" ~> sum <~ ")"
  private def product: Parser[Expr] =
    factor ~ rep("*" ~> factor) ^^ { case f ~ fs => fs.foldLeft(f)(Mul(_, _)) }
  private def sum: Parser[Expr] =
    product ~ rep("+" ~> product) ^^ { case p ~ ps => ps.foldLeft(p)(Add(_, _)) }

  def read(text: String): Either[String, Expr] = parseAll(sum, text) match
    case Success(e, _)       => Right(e)
    case NoSuccess(why, at)  => Left(s"$why at column ${at.pos.column}")

@main def calculate(input: String*): Unit =
  for line <- input do
    println(ExprParser.read(line).fold(e => s"? $e", e => s"$line = ${e.eval}"))
