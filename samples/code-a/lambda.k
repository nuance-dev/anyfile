// The lambda calculus, defined and running
module LAMBDA-SYNTAX
  imports DOMAINS-SYNTAX
  imports KVAR-SYNTAX

  syntax Val ::= KVar
               | "lambda" KVar "." Exp  [binder]
  syntax Exp ::= Val
               | Exp Exp                [strict, left]
               | "(" Exp ")"            [bracket]
endmodule

module LAMBDA
  imports LAMBDA-SYNTAX
  imports SUBSTITUTION

  syntax KResult ::= Val
  configuration <k> $PGM:Exp </k>

  rule (lambda X:KVar . E:Exp) V:Val => E[V / X]
endmodule
