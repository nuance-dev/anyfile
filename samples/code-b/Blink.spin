CON
  _clkmode = xtal1 + pll16x
  _xinfreq = 5_000_000
  LED_FIRST = 16
  LED_LAST  = 23

VAR
  long stack[32]

PUB Main | pin
  cognew(Heartbeat(LED_LAST), @stack)
  dira[LED_FIRST..LED_LAST - 1]~~
  repeat
    repeat pin from LED_FIRST to LED_LAST - 1
      outa[pin]~~
      waitcnt(clkfreq / 20 + cnt)
      outa[pin]~

PRI Heartbeat(pin)
  dira[pin]~~
  repeat
    !outa[pin]
    waitcnt(clkfreq / 2 + cnt)
