contract;

use std::{asset::transfer, auth::msg_sender, call_frames::msg_asset_id, context::msg_amount};

abi Wallet {
    #[storage(read, write), payable]
    fn receive();

    #[storage(read, write)]
    fn send(amount: u64, to: Address);

    #[storage(read)]
    fn balance() -> u64;
}

storage {
    balance: u64 = 0,
}

const OWNER = Address::from(0x09c0b2d1a486c439a87bcba6b46a7a1a23f3897cc83a94521a96da5c23bc58db);

impl Wallet for Contract {
    #[storage(read, write), payable]
    fn receive() {
        require(msg_asset_id() == AssetId::base(), "wrong asset");
        storage.balance.write(storage.balance.read() + msg_amount());
    }

    #[storage(read, write)]
    fn send(amount: u64, to: Address) {
        require(msg_sender().unwrap() == Identity::Address(OWNER), "not the owner");
        let held = storage.balance.read();
        require(held >= amount, "not enough");
        storage.balance.write(held - amount);
        transfer(Identity::Address(to), AssetId::base(), amount);
    }

    #[storage(read)]
    fn balance() -> u64 {
        storage.balance.read()
    }
}
