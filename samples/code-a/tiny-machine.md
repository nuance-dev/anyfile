;; Machine description for a small imaginary chip
;; Two registers, three instructions, no regrets.

(define_constants
  [(SP_REGNUM 14)
   (PC_REGNUM 15)])

(define_attr "length" "" (const_int 2))

(define_insn "addsi3"
  [(set (match_operand:SI 0 "register_operand" "=r,r")
        (plus:SI (match_operand:SI 1 "register_operand" "%0,r")
                 (match_operand:SI 2 "general_operand" "r,i")))]
  ""
  "@
   add\t%0,%2
   addi\t%0,%1,%2"
  [(set_attr "length" "2,4")])

(define_expand "movsi"
  [(set (match_operand:SI 0 "general_operand" "")
        (match_operand:SI 1 "general_operand" ""))]
  ""
{
  if (!register_operand (operands[0], SImode))
    operands[1] = force_reg (SImode, operands[1]);
})

(define_insn "jump"
  [(set (pc) (label_ref (match_operand 0 "" "")))]
  ""
  "br\t%l0")
