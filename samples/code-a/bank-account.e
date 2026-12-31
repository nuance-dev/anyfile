# Objects that promise: an account that nobody else can reach into.
def makeAccount(owner :String) {
    var balance := 0
    def account {
        to deposit(amount :int) {
            require(amount > 0)
            balance += amount
        }
        to withdraw(amount :int) {
            if (amount > balance) { throw(`$owner has only $balance`) }
            balance -= amount
            return amount
        }
        to getBalance() { return balance }
    }
    return account
}

def alice := makeAccount("Alice")
alice.deposit(100)

when (alice <- getBalance()) -> {
    println(`Alice has ${alice.getBalance()}`)
} catch problem {
    println(`No answer: $problem`)
}
