package Gcd;

import FIFO :: *;

interface Gcd_IFC;
   method Action start(Bit#(32) a, Bit#(32) b);
   method ActionValue#(Bit#(32)) result();
endinterface

// The oldest algorithm there is, as a circuit
(* synthesize *)
module mkGcd (Gcd_IFC);
   Reg#(Bit#(32)) x    <- mkReg(0);
   Reg#(Bit#(32)) y    <- mkReg(0);
   Reg#(Bool)     busy <- mkReg(False);

   rule swap (busy && x > y && y != 0);
      x <= y;
      y <= x;
   endrule

   rule subtract (busy && x <= y && y != 0);
      y <= y - x;
   endrule

   method Action start(Bit#(32) a, Bit#(32) b) if (!busy);
      x <= a;
      y <= b;
      busy <= True;
   endmethod

   method ActionValue#(Bit#(32)) result() if (busy && y == 0);
      busy <= False;
      return x;
   endmethod
endmodule

endpackage
