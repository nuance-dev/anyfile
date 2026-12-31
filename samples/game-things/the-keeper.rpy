define k = Character("The keeper", color="#c8a060")

label start:
    scene start
    "The ferry leaves you on a dark pier. One lantern is lit at the end of it, and the keeper is nowhere to be seen."
    menu:
        "Walk to the lantern":
            jump lantern
        "Call out for the keeper":
            jump echo

label lantern:
    scene lantern
    "The glass is warm. Someone was here a minute ago. Behind it, a stair goes down to the water and a path climbs to the house."
    menu:
        "Take the stair":
            jump stair
        "Take the path":
            jump house

label echo:
    scene echo
    "Your voice comes back from the cliff, a little later than it should."
    menu:
        "Try the lantern after all":
            jump lantern
        "Follow the echo":
            jump cliff

label stair:
    scene stair
    "Forty steps, each one wetter than the last. A small boat is tied at the bottom."
    menu:
        "Untie the boat":
            jump boat
        "Climb back up":
            jump lantern

label house:
    scene house
    "The door is open. Two cups on the table, one still steaming."
    menu:
        "Sit and wait":
            jump keeper
        "Look for the back door":
            jump cliff

label cliff:
    scene cliff
    "From here you can see it all: the pier, the lantern, and a figure in a boat, rowing away."
    menu:
        "Wave":
            jump keeper
        "Run down to the water":
            jump stair

label boat:
    scene boat
    "The rope slips. The current knows where it is going, and for once so do you."
    return

label keeper:
    scene keeper
    k "You are early."
    "The second cup is poured."
    return
