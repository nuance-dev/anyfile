/* A calculator for the terminal. */
%{
#include <stdio.h>
#include <math.h>
#include <ctype.h>
int yylex(void);
void yyerror(const char *s) { fprintf(stderr, "%s\n", s); }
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
| exp '\n'  { printf("= %.10g\n", $1); }
;

exp:
  NUM
| exp '+' exp        { $$ = $1 + $3; }
| exp '-' exp        { $$ = $1 - $3; }
| exp '*' exp        { $$ = $1 * $3; }
| exp '/' exp        { $$ = $1 / $3; }
| '-' exp %prec NEG  { $$ = -$2; }
| exp '^' exp        { $$ = pow($1, $3); }
| '(' exp ')'        { $$ = $2; }
;
%%

int yylex(void) {
  int c = getchar();
  while (c == ' ' || c == '\t') c = getchar();
  if (c == '.' || isdigit(c)) {
    ungetc(c, stdin);
    if (scanf("%lf", &yylval) != 1) return YYUNDEF;
    return NUM;
  }
  return c == EOF ? YYEOF : c;
}

int main(void) { return yyparse(); }
