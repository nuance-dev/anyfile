define keeper = Character("The keeper", color="#8ec7ff")
default lamp_lit = False

label start:
    scene bg lighthouse night with fade
    play music "waves.ogg" fadein 2.0

    "The stairs go up and up."
    show keeper tired at right with dissolve
    keeper "You came. The lamp is out and the boats are near."

    menu:
        "Light the lamp.":
            $ lamp_lit = True
            jump lamp
        "Ask about the boats.":
            keeper "Three of them. Hurry, please."
            jump lamp

label lamp:
    if lamp_lit:
        with flash
        "Light falls across the water."
    else:
        "Somewhere below, a horn sounds."
    return
