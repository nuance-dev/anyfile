/**
* Name: Prey and grass
* Tags: animal, grid
*/
model prey

global {
	int nb_preys <- 60;
	float mean_energy -> {mean(prey collect each.energy)};

	init {
		create prey number: nb_preys;
	}
}

species prey skills: [moving] {
	float energy <- rnd(1.0) max: 1.0 update: energy - 0.02;

	reflex wander { do wander amplitude: 60.0 speed: 1.0; }

	reflex eat when: meadow(location).food > 0.1 {
		ask meadow(location) { food <- food - 0.1; }
		energy <- energy + 0.1;
	}

	reflex die when: energy <= 0 { do die; }

	aspect base { draw circle(1) color: #firebrick; }
}

grid meadow width: 50 height: 50 neighbors: 4 {
	float food <- rnd(1.0) max: 1.0 update: food + 0.01;
	rgb color <- rgb(255 * (1 - food), 255, 255 * (1 - food)) update: rgb(255 * (1 - food), 255, 255 * (1 - food));
}

experiment main type: gui {
	parameter "Animals" var: nb_preys min: 1 max: 1000;
	output {
		display field { grid meadow; species prey aspect: base; }
		monitor "Mean energy" value: mean_energy;
	}
}
