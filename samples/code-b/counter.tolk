import "@stdlib/tvm-dicts"

struct Storage {
    id: uint32
    counter: uint64
}

struct (0x7e8764ef) IncreaseCounter {
    queryId: uint64
    increaseBy: uint32
}

struct (0x3a752f06) ResetCounter {
    queryId: uint64
}

type AllowedMessage = IncreaseCounter | ResetCounter

fun Storage.load() {
    return Storage.fromCell(contract.getData());
}

fun onInternalMessage(in: InMessage) {
    val msg = lazy AllowedMessage.fromSlice(in.body);

    match (msg) {
        IncreaseCounter => {
            var storage = Storage.load();
            storage.counter += msg.increaseBy;
            contract.setData(storage.toCell());
        }
        ResetCounter => {
            var storage = Storage.load();
            storage.counter = 0;
            contract.setData(storage.toCell());
        }
        else => {
            assert (in.body.isEmpty()) throw 0xFFFF;
        }
    }
}

get fun currentCounter(): int {
    return Storage.load().counter;
}
