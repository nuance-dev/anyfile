// A wizard who turns people into frogs
mob/wizard
	icon = 'wizard.dmi'
	var/mana = 50

	verb/polymorph(mob/target in view(5))
		set category = "Spells"
		if(mana < 20)
			usr << "You are too tired."
			return
		mana -= 20
		view() << "<b>[src]</b> points at [target]!"
		new /mob/frog(target.loc, target)

mob/frog
	icon = 'frog.dmi'
	var/mob/inside

	New(loc, mob/victim)
		..()
		inside = victim
		victim.loc = src
		spawn(rand(50, 100))
			inside.loc = src.loc
			del(src)

world
	name = "The Swamp"
	turf = /turf/grass
	view = 7
