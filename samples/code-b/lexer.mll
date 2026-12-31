{
  open Parser
  exception Error of string
}

let digit = ['0'-'9']
let space = [' ' '\t' '\r']

rule token = parse
  | space+          { token lexbuf }
  | '\n'            { Lexing.new_line lexbuf; token lexbuf }
  | digit+ as n     { INT (int_of_string n) }
  | '+'             { PLUS }
  | '*'             { TIMES }
  | '('             { LPAREN }
  | ')'             { RPAREN }
  | "(*"            { comment lexbuf }
  | eof             { EOF }
  | _ as c          { raise (Error (Printf.sprintf "unexpected %C" c)) }

and comment = parse
  | "*)"            { token lexbuf }
  | _               { comment lexbuf }
