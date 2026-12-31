turtles-own [ clock ]

to setup
  clear-all
  create-turtles 200 [
    setxy random-xcor random-ycor
    set shape "circle"
    set clock random 10
    recolor
  ]
  reset-ticks
end

to go
  ask turtles [
    right random-float 90 - random-float 90
    forward 1
    set clock (clock + 1) mod 10
    if clock > 2 and any? turtles in-radius 1 with [ color = yellow ] [
      set clock 2   ;; a neighbour flashed, so flash sooner
    ]
    recolor
  ]
  tick
end

to recolor
  set color ifelse-value (clock < 2) [ yellow ] [ gray - 2 ]
end
