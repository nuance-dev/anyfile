# pragma version ^0.4.0
"""
@title Raise money, or give it all back
@license MIT
"""

event Pledged:
    backer: indexed(address)
    amount: uint256

creator: public(immutable(address))
goal: public(immutable(uint256))
deadline: public(immutable(uint256))
pledges: public(HashMap[address, uint256])


@deploy
def __init__(_goal: uint256, _days: uint256):
    creator = msg.sender
    goal = _goal
    deadline = block.timestamp + _days * 86400


@external
@payable
def pledge():
    assert block.timestamp < deadline, "too late"
    self.pledges[msg.sender] += msg.value
    log Pledged(backer=msg.sender, amount=msg.value)


@external
def refund():
    assert block.timestamp >= deadline and self.balance < goal, "nothing to refund"
    amount: uint256 = self.pledges[msg.sender]
    self.pledges[msg.sender] = 0
    send(msg.sender, amount)


@external
def collect():
    assert self.balance >= goal, "goal not reached"
    send(creator, self.balance)
