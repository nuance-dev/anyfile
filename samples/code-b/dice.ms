// Roll some dice and draw a bar for each total
rollDice = function(count=2, sides=6)
	total = 0
	for i in range(1, count)
		total = total + floor(rnd * sides) + 1
	end for
	return total
end function

tally = {}
for i in range(2, 12)
	tally[i] = 0
end for

for i in range(1, 500)
	r = rollDice
	tally[r] = tally[r] + 1
end for

for kv in tally
	print kv.key + ": " + "#" * (kv.value / 2)
end for
