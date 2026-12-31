/* A calculator for the browser */
%lex
%%

\s+                   /* skip whitespace */
[0-9]+("."[0-9]+)?\b  return 'NUMBER'
"*"                   return '*'
"/"                   return '/'
"-"                   return '-'
"+"                   return '+'
"^"                   return '^'
"("                   return '('
")"                   return ')'
<<EOF>>               return 'EOF'
.                     return 'INVALID'

/lex

%left '+' '-'
%left '*' '/'
%right '^'
%left UMINUS

%start expressions

%%

expressions
    : e EOF
        { return $1; }
    ;

e
    : e '+' e           { $$ = $1 + $3; }
    | e '-' e           { $$ = $1 - $3; }
    | e '*' e           { $$ = $1 * $3; }
    | e '/' e           { $$ = $1 / $3; }
    | e '^' e           { $$ = Math.pow($1, $3); }
    | '-' e %prec UMINUS { $$ = -$2; }
    | '(' e ')'         { $$ = $2; }
    | NUMBER            { $$ = Number(yytext); }
    ;
