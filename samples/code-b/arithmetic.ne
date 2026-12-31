# Sums and products, with the usual order
@builtin "whitespace.ne"
@builtin "number.ne"

main -> _ sum _ {% d => d[1] %}

sum -> sum _ "+" _ product {% d => d[0] + d[4] %}
     | sum _ "-" _ product {% d => d[0] - d[4] %}
     | product             {% id %}

product -> product _ "*" _ factor {% d => d[0] * d[4] %}
         | product _ "/" _ factor {% d => d[0] / d[4] %}
         | factor                 {% id %}

factor -> "(" _ sum _ ")" {% d => d[2] %}
        | decimal         {% id %}
