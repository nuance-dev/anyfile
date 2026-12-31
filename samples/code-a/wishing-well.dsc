# Throw in a gold nugget and see what happens.
wishing_well:
    type: world
    debug: false
    events:
        on player drops gold_nugget:
        - wait 1s
        - if !<context.location.material.name.contains_text[water]>:
            - stop
        - remove <context.entity>
        - random:
            - give diamond
            - narrate "<&b>The water is still."
            - strike no_damage <context.location>
        - playsound <player> sound:entity_player_splash

wish_command:
    type: command
    name: wish
    description: Tells you where the well is.
    usage: /wish
    script:
    - narrate "The well is <player.location.distance[<server.flag[well]>].round> blocks away."
