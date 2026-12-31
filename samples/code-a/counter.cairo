#[starknet::interface]
trait ICounter<T> {
    fn get(self: @T) -> u128;
    fn increase(ref self: T, by: u128);
}

#[starknet::contract]
mod Counter {
    use starknet::storage::{StoragePointerReadAccess, StoragePointerWriteAccess};

    #[storage]
    struct Storage {
        count: u128,
    }

    #[abi(embed_v0)]
    impl CounterImpl of super::ICounter<ContractState> {
        fn get(self: @ContractState) -> u128 {
            self.count.read()
        }

        fn increase(ref self: ContractState, by: u128) {
            assert(by != 0, 'by cannot be 0');
            self.count.write(self.count.read() + by);
        }
    }
}
