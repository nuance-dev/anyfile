//===- TinyRegisters.td - The registers of a small chip ----*- tablegen -*-===//

include "llvm/Target/Target.td"

class TinyReg<bits<4> num, string n> : Register<n> {
  let Namespace = "Tiny";
  let HWEncoding{3-0} = num;
}

// Sixteen registers, r0 to r15
foreach i = 0-15 in
  def R#i : TinyReg<i, "r"#i>;

def GPR : RegisterClass<"Tiny", [i32], 32, (sequence "R%u", 0, 15)> {
  let AltOrders = [(add (sequence "R%u", 4, 15))];
}

multiclass Arith<string name, SDNode op> {
  def rr : Instruction {
    let OutOperandList = (outs GPR:$rd);
    let InOperandList = (ins GPR:$ra, GPR:$rb);
    let AsmString = name # "\t$rd, $ra, $rb";
    let Pattern = [(set i32:$rd, (op i32:$ra, i32:$rb))];
  }
}

defm ADD : Arith<"add", add>;
defm MUL : Arith<"mul", mul>;
