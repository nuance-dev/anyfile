package orchestra

// Every section needs a chair and at least one player.
#Section: {
	name:    string
	chair:   string
	players: int & >=1 & <=40
	seats:   players + 1
	clef:    *"treble" | "alto" | "tenor" | "bass"
}

sections: [Name=string]: #Section & {name: Name}

sections: {
	violins: {chair: "first desk", players: 16}
	violas: {chair: "second desk", players: 12, clef: "alto"}
	cellos: {chair: "front left", players: 10, clef: "bass"}
}

total: violins.players + violas.players
let violins = sections.violins
let violas = sections.violas
