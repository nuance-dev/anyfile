// Money may move, but never appear or vanish
module bank {
  val ADDRESSES = Set("alpha", "beta", "gamma")
  var balances: str -> int

  action init = {
    balances' = ADDRESSES.mapBy(_ => 100)
  }

  action transfer(from: str, to: str, amount: int): bool = all {
    from != to,
    balances.get(from) >= amount,
    balances' = balances
      .setBy(from, b => b - amount)
      .setBy(to, b => b + amount),
  }

  action step = {
    nondet from = ADDRESSES.oneOf()
    nondet to = ADDRESSES.oneOf()
    nondet amount = 1.to(100).oneOf()
    transfer(from, to, amount)
  }

  val total = ADDRESSES.fold(0, (sum, a) => sum + balances.get(a))
  val conserved = total == 300
}
