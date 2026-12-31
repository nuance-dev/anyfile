grammar Calculator;

// Later rules bind less tightly.
expression
    : '(' expression ')'                    # Group
    | <assoc=right> expression '^' expression # Power
    | expression op=('*' | '/') expression  # Product
    | expression op=('+' | '-') expression  # Sum
    | NUMBER                                # Number
    | NAME                                  # Variable
    ;

NUMBER : DIGIT+ ('.' DIGIT+)? ;
NAME   : [a-zA-Z_] [a-zA-Z_0-9]* ;

fragment DIGIT : [0-9] ;

COMMENT : '//' ~[\r\n]* -> skip ;
SPACE   : [ \t\r\n]+ -> skip ;
