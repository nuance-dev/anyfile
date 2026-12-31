; A starfield, as on every home computer
Graphics 640, 480
SetBuffer BackBuffer()

Type Star
	Field x#, y#, z#
End Type

For i = 1 To 300
	s.Star = New Star
	s\x = Rnd(-320, 320)
	s\y = Rnd(-240, 240)
	s\z = Rnd(1, 100)
Next

While Not KeyHit(1)
	Cls
	For s.Star = Each Star
		s\z = s\z - 0.5
		If s\z <= 0 Then s\z = 100
		c = 255 - s\z * 2.5
		Color c, c, c
		Plot 320 + s\x * 50 / s\z, 240 + s\y * 50 / s\z
	Next
	Flip
Wend
End
