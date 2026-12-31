use aiken/collection/list
use cardano/transaction.{OutputReference, Transaction}

pub type Datum {
  owner: ByteArray,
}

pub type Redeemer {
  message: ByteArray,
}

/// Unlocks when the owner signs and says hello.
validator hello_vesting {
  spend(
    datum: Option<Datum>,
    redeemer: Redeemer,
    _own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(Datum { owner }) = datum
    let says_hello = redeemer.message == "Hello, World!"
    let is_signed = list.has(self.extra_signatories, owner)
    and { says_hello, is_signed }
  }
}
