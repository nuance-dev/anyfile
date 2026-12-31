import Nat "mo:base/Nat";
import Text "mo:base/Text";

// A counter that remembers its value across upgrades
actor Counter {
  stable var value : Nat = 0;

  public func increment() : async Nat {
    value += 1;
    return value;
  };

  public shared ({ caller }) func reset() : async Text {
    value := 0;
    return "Reset";
  };

  public query func get() : async Text {
    return "The count is " # Nat.toText(value);
  };
};
