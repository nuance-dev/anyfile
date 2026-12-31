// Reads "#ff8800", "#f80" and "rgb(255, 136, 0)"
{{
  const hex = s => parseInt(s.length === 1 ? s + s : s, 16);
}}

Colour "colour"
  = "#" d:(@Hex2 @Hex2 @Hex2) !Hex { return d; }
  / "#" d:(@Hex @Hex @Hex) !Hex    { return d.map(hex); }
  / "rgb"i _ "(" _ r:Byte _ "," _ g:Byte _ "," _ b:Byte _ ")" { return [r, g, b]; }

Hex2 = d:$(Hex Hex) { return hex(d); }
Hex  = [0-9a-f]i

Byte
  = n:$[0-9]+ &{ return +n < 256; } { return +n; }

_ "space" = [ \t\r\n]*
