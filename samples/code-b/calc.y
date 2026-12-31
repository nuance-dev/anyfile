%{
#include <math.h>
#include <stdio.h>
int yylex(void);
void yyerror(const char *);
%}

%define api.value.type {double}
%token NUM
%left '-' '+'
%left '*' '/'
%precedence NEG
%right '^'

%%

input:
  %empty
| input line
;

line:
  '\n'
| exp '\n'      { printf("%.10g\n", $1); }
| error '\n'    { yyerrok; }
;

exp:
  NUM
| exp '+' exp        { $$ = $1 + $3; }
| exp '-' exp        { $$ = $1 - $3; }
| exp '*' exp        { $$ = $1 * $3; }
| exp '/' exp        { $$ = $1 / $3; }
| '-' exp  %prec NEG { $$ = -$2; }
| exp '^' exp        { $$ = pow($1, $3); }
| '(' exp ')'        { $$ = $2; }
;

%%

void yyerror(const char *s) { fprintf(stderr, "%s\n", s); }
int main(void) { return yyparse(); }
