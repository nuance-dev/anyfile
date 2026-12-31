/* Reads a tiny language: names, numbers, strings. */
package org.example.tiny;

%%

%class Scanner
%public
%unicode
%line
%column
%type Token

%{
  private final StringBuilder text = new StringBuilder();
  private Token token(Kind kind) { return new Token(kind, yytext(), yyline + 1, yycolumn + 1); }
%}

Newline = \r | \n | \r\n
Space   = {Newline} | [ \t\f]
Name    = [:jletter:] [:jletterdigit:]*
Number  = 0 | [1-9][0-9]*

%state STRING

%%

<YYINITIAL> {
  "let"      { return token(Kind.LET); }
  "="        { return token(Kind.EQUALS); }
  {Name}     { return token(Kind.NAME); }
  {Number}   { return token(Kind.NUMBER); }
  \"         { text.setLength(0); yybegin(STRING); }
  {Space}    { /* nothing to see */ }
}

<STRING> {
  \"         { yybegin(YYINITIAL); return new Token(Kind.STRING, text.toString(), yyline + 1, yycolumn + 1); }
  [^\n\r\"\\]+ { text.append(yytext()); }
  \\n        { text.append('\n'); }
}

[^]          { throw new Error("What is " + yytext() + " doing here?"); }
