module example::silver {
    use std::option;
    use sui::coin::{Self, Coin, TreasuryCap};
    use sui::transfer;
    use sui::tx_context::{Self, TxContext};

    /// The type that names this coin. It can only be made once.
    public struct SILVER has drop {}

    fun init(witness: SILVER, ctx: &mut TxContext) {
        let (treasury, metadata) = coin::create_currency(
            witness, 6, b"SLV", b"Silver", b"A coin for practice", option::none(), ctx
        );
        transfer::public_freeze_object(metadata);
        transfer::public_transfer(treasury, tx_context::sender(ctx));
    }

    public entry fun mint(
        cap: &mut TreasuryCap<SILVER>, amount: u64, to: address, ctx: &mut TxContext
    ) {
        let coin: Coin<SILVER> = coin::mint(cap, amount, ctx);
        transfer::public_transfer(coin, to);
    }
}
