# Lights the way for anyone carrying a lantern
execute as @a[nbt={SelectedItem:{id:"minecraft:lantern"}}] at @s run tag @s add lantern
execute as @a[tag=lantern] at @s if block ~ ~1 ~ minecraft:air run setblock ~ ~1 ~ minecraft:light[level=14]

# Forget the lights that nobody stands near
execute as @e[type=minecraft:marker,tag=glow] at @s unless entity @p[distance=..3] run function lamps:remove

# A small reward the first time
execute as @a[tag=lantern,advancements={lamps:first_light=false}] run title @s actionbar {"text":"The dark steps back","color":"gold"}
advancement grant @a[tag=lantern] only lamps:first_light

tag @a remove lantern
scoreboard players add #ticks lamps 1
schedule function lamps:lantern 5t replace
