/*
A box of bandages: gives 25 health, comes back after 30 seconds
*/
void() medkit_touch =
{
	if (other.classname != "player")
		return;
	if (other.health >= 100)
		return;

	other.health = other.health + 25;
	if (other.health > 100)
		other.health = 100;

	sprint (other, "You feel better.\n");
	sound (other, CHAN_ITEM, "items/r_item1.wav", 1, ATTN_NORM);
	stuffcmd (other, "bf\n");

	self.model = string_null;
	self.solid = SOLID_NOT;
	self.nextthink = time + 30;
	self.think = SUB_regen;
};

void() item_medkit =
{
	precache_model ("maps/b_bh25.bsp");
	precache_sound ("items/r_item1.wav");
	setmodel (self, "maps/b_bh25.bsp");
	setsize (self, '0 0 0', '32 32 56');
	self.touch = medkit_touch;
	StartItem ();
};
