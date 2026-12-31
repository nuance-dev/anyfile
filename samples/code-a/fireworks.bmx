SuperStrict
Graphics 800, 600

Type TSpark
	Global all:TList = New TList
	Field x:Float, y:Float, dx:Float, dy:Float, life:Int = 60

	Function Burst(x:Float, y:Float)
		For Local angle:Int = 0 Until 360 Step 10
			Local s:TSpark = New TSpark
			s.x = x; s.y = y
			s.dx = Cos(angle) * Rnd(1, 4)
			s.dy = Sin(angle) * Rnd(1, 4)
			all.AddLast(s)
		Next
	End Function

	Method Update()
		x :+ dx; y :+ dy; dy :+ 0.05; life :- 1
		SetAlpha life / 60.0
		DrawOval x, y, 4, 4
		If life <= 0 Then all.Remove(Self)
	End Method
End Type

Repeat
	Cls
	If MouseHit(1) Then TSpark.Burst(MouseX(), MouseY())
	For Local s:TSpark = EachIn TSpark.all
		s.Update()
	Next
	Flip
Until KeyHit(KEY_ESCAPE)
