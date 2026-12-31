with Ada.Text_IO; use Ada.Text_IO;

procedure Traffic_Light is
   type Colour is (Red, Red_And_Amber, Green, Amber);

   Light : Colour := Red;

   function Next (C : Colour) return Colour is
     (if C = Colour'Last then Colour'First else Colour'Succ (C));

   function Wait (C : Colour) return Duration is
     (case C is
         when Red | Green           => 3.0,
         when Red_And_Amber | Amber => 1.0);
begin
   for Step in 1 .. 8 loop
      Put_Line (Step'Image & ": " & Light'Image);
      delay Wait (Light);
      Light := Next (Light);
   end loop;
end Traffic_Light;
