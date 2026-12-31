/* Counts lines, words and letters. */
%{
#include <stdio.h>
static long lines, words, letters;
%}

%option noyywrap nounput noinput

WORD   [^ \t\n]+

%%

{WORD}   { words++; letters += yyleng; }
\n       { lines++; letters++; }
.        { letters++; }

%%

int main(int argc, char **argv)
{
    if (argc > 1 && !(yyin = fopen(argv[1], "r"))) {
        perror(argv[1]);
        return 1;
    }
    yylex();
    printf("%8ld%8ld%8ld\n", lines, words, letters);
    return 0;
}
