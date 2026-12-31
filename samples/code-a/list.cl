(* A list of numbers that knows how to add itself up. *)
class List {
   sum() : Int { 0 };
   cons(i : Int) : List { (new Cons).init(i, self) };
};

class Cons inherits List {
   head : Int;
   tail : List;

   init(i : Int, rest : List) : List {
      {
         head <- i;
         tail <- rest;
         self;
      }
   };

   sum() : Int { head + tail.sum() };
};

class Main inherits IO {
   main() : Object {
      let numbers : List <- (new List).cons(3).cons(4).cons(5) in {
         out_string("The sum is ");
         out_int(numbers.sum());
         out_string("\n");
      }
   };
};
