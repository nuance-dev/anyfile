import gpio
import monitor

LED ::= 2
BUTTON ::= 0

/// Blinks faster every time the button is pressed.
main:
  led := gpio.Pin LED --output
  button := gpio.Pin BUTTON --input --pull-up
  delay := Duration --ms=800

  task::
    while true:
      button.wait-for 0
      delay = delay * 0.7
      if delay < (Duration --ms=40): delay = Duration --ms=800
      print "every $delay.in-ms ms"
      button.wait-for 1

  value := 0
  while true:
    value ^= 1
    led.set value
    sleep delay
