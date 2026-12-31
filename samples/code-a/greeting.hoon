::  Greets a ship by name, politely
::
/+  default-agent
|=  [name=@t times=@ud]
^-  (list tape)
=/  hello=tape  "Hello, {(trip name)}!"
=|  out=(list tape)
|-
?:  =(times 0)
  (flop out)
%=  $
  times  (dec times)
  out    [hello out]
==
