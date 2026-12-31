module lang::exp::Exp

import IO;
import ParseTree;

layout Whitespace = [\t\ \n\r]*;
lexical IntegerLiteral = [0-9]+;

start syntax Exp
  = IntegerLiteral
  | bracket "(" Exp ")"
  > left Exp "*" Exp
  > left Exp "+" Exp
  ;

public int eval(str txt) = eval(parse(#start[Exp], txt).top);

int eval((Exp)`<IntegerLiteral l>`) = toInt("<l>");
int eval((Exp)`<Exp a> * <Exp b>`)  = eval(a) * eval(b);
int eval((Exp)`<Exp a> + <Exp b>`)  = eval(a) + eval(b);
int eval((Exp)`( <Exp e> )`)        = eval(e);

test bool order() = eval("2 + 3 * 4") == 14;
