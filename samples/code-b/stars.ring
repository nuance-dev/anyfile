# Prints a sky full of stars
load "stdlib.ring"

width = 60  height = 12
sky = newlist(height, width)

for i = 1 to 40
    sky[random(height - 1) + 1][random(width - 1) + 1] = 1
next

for row in sky
    line = ""
    for cell in row
        if cell = 1  line += "*"  else  line += " "  ok
    next
    see line + nl
next

see "Stars: " + count(sky) + nl

func count grid
    n = 0
    for row in grid  for cell in row  if cell = 1  n++  ok  next  next
    return n
