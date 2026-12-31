%x mu comment

%%

[^\x00]*?/("{{")   {
                     if (yytext.slice(-1) === "\\") {
                       yytext = yytext.slice(0, -1);
                     } else {
                       this.begin("mu");
                     }
                     if (yytext) return 'CONTENT';
                   }
[^\x00]+           return 'CONTENT';

<comment>[\s\S]*?"--}}"  { this.popState(); return 'COMMENT'; }

<mu>"{{!--"        { this.popState(); this.begin('comment'); }
<mu>"{{#"          return 'OPEN_BLOCK';
<mu>"{{/"          return 'OPEN_ENDBLOCK';
<mu>"{{"           return 'OPEN';
<mu>"}}"           { this.popState(); return 'CLOSE'; }
<mu>[a-zA-Z_]\w*   return 'ID';
<mu>\s+            /* skip */
<*><<EOF>>         return 'EOF';
