note
	description: "A bank account that cannot go below zero"

class
	ACCOUNT

create
	make

feature {NONE} -- Initialization

	make (a_owner: STRING)
			-- Open an empty account for `a_owner'.
		require
			has_name: not a_owner.is_empty
		do
			owner := a_owner
		ensure
			empty: balance = 0
		end

feature -- Access

	owner: STRING
	balance: INTEGER

feature -- Money

	withdraw (sum: INTEGER)
			-- Take `sum' out.
		require
			positive: sum > 0
			enough: sum <= balance
		do
			balance := balance - sum
		ensure
			less: balance = old balance - sum
		end

invariant
	never_negative: balance >= 0

end
