#!/usr/bin/env io
// Objects come from other objects. There is nothing else.
Account := Object clone do(
    balance := 0
    owner := "nobody"

    deposit := method(amount,
        balance = balance + amount
        self
    )

    show := method(
        write(owner, " has ", balance, "\n")
    )
)

ada := Account clone
ada owner = "Ada"
ada deposit(100) deposit(20) show

Number double := method(self * 2)
list(1, 2, 3) map(double) println

unless := method(call sender doMessage(if(call evalArgAt(0) not, call argAt(1), call argAt(2))))
unless(ada balance > 1000, "Not rich yet" println)
