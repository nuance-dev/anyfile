"The Keeper" by A Test Author

The story headline is "A very small mystery". The release number is 1.

Volume 1 - The Shore

Chapter 1 - The Pier

The Dark Pier is a room. "The ferry is already a sound more than a shape. At the north end, a lantern burns[if the lantern has been handled] a little lower than before[end if]."

The lantern is a device in the Dark Pier. The lantern is switched on. The description is "The glass is warm. Someone was here a minute ago."

The Lantern Stair is down from the Dark Pier. "Forty steps, each one wetter than the last."

The rowing boat is an enterable container in the Lantern Stair. "A small boat is tied to the last step."

Chapter 2 - The House

The Kitchen is north of the Dark Pier. "Two cups on the table, one still steaming."

The table is a supporter in the Kitchen. The first cup and the second cup are on the table.

The keeper is a man in the Kitchen. "The keeper looks at the clock, then at you."

Instead of asking the keeper about something:
	say "'You are early,' he says, and pours the second cup.";
	now the player carries the second cup.

Volume 2 - The Tide

Every turn when the turn count is greater than 9:
	if the player is in the Lantern Stair:
		say "The water has reached the thirtieth step.";
	otherwise:
		say "Somewhere below, the tide turns over in its sleep."

Table of Tides
hour	height	remark
6	2	"Low, and quiet."
12	9	"High. The boat pulls at its rope."
18	3	"Going out again."

Test me with "examine lantern / north / ask keeper about boat / south / down".
