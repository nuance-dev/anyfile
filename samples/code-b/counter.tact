import "@stdlib/deploy";
import "@stdlib/ownable";

message Add {
    queryId: Int as uint64;
    amount: Int as uint32;
}

contract Counter with Deployable, Ownable {
    owner: Address;
    id: Int as uint32;
    value: Int as uint64 = 0;

    init(owner: Address, id: Int) {
        self.owner = owner;
        self.id = id;
    }

    receive(msg: Add) {
        self.value += msg.amount;
        self.notify("Added".asComment());
    }

    receive("reset") {
        self.requireOwner();
        self.value = 0;
    }

    get fun counter(): Int {
        return self.value;
    }
}
