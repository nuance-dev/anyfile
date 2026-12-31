@0x9eb32e19f86ee174;

# An address book, the usual example.
struct Person {
  id @0 :UInt32;
  name @1 :Text;
  email @2 :Text;
  phones @3 :List(PhoneNumber);

  struct PhoneNumber {
    number @0 :Text;
    type @1 :Type;

    enum Type {
      mobile @0;
      home @1;
      work @2;
    }
  }

  employment :union {
    unemployed @4 :Void;
    employer @5 :Text;
    school @6 :Text;
  }
}

interface AddressBook {
  find @0 (name :Text) -> (people :List(Person));
  add @1 (person :Person) -> ();
}
