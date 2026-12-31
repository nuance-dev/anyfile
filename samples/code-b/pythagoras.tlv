\m4_TLV_version 1d: tl-x.org
\SV
   // Computes the long side of a triangle in three clock cycles
   m4_makerchip_module
\TLV
   |calc
      @1
         $reset = *reset;
         $aa[3:0] = $rand1[3:0];
         $bb[3:0] = $rand2[3:0];
         $valid = ! $reset;
      ?$valid
         @1
            $aa_sq[7:0] = $aa ** 2;
            $bb_sq[7:0] = $bb ** 2;
         @2
            $cc_sq[8:0] = $aa_sq + $bb_sq;
         @3
            $cc[4:0] = sqrt($cc_sq);

   *passed = *cyc_cnt > 40;
   *failed = 1'b0;
\SV
   endmodule
