; What each piece of the language is called
(comment) @comment
(string_literal) @string
(escape_sequence) @string.escape
[(integer) (float)] @number
["if" "else" "for" "while" "return"] @keyword

(function_definition
  name: (identifier) @function)

(call_expression
  function: [
    (identifier) @function.call
    (field_expression field: (field_identifier) @function.method)
  ])

((identifier) @constant
  (#match? @constant "^[A-Z][A-Z0-9_]+$"))

(parameters
  (parameter
    pattern: (identifier) @variable.parameter
    type: (_) @type)?)

["(" ")" "[" "]" "{" "}"] @punctuation.bracket
