script "farm-snow.ash";
notify example;
since r27000;

import <zlib.ash>

record place {
	location where;
	int turns;
};

boolean ready() {
	if (my_adventures() == 0) {
		print("You are out of adventures.", "red");
		return false;
	}
	return my_hp() > my_maxhp() / 2 || restore_hp(0);
}

void main(int turns) {
	place snow;
	snow.where = $location[The Icy Peak];
	snow.turns = turns;

	foreach thing in $items[snow pants, eXtreme scarf]
		if (available_amount(thing) > 0) equip(thing);

	while (snow.turns > 0 && ready()) {
		adventure(1, snow.where);
		snow.turns -= 1;
	}
	print("Found " + item_amount($item[snowball]) + " snowballs.");
}
