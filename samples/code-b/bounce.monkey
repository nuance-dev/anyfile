Strict

Import mojo

Class Bounce Extends App
	Field x:Float = 100, y:Float = 80
	Field dx:Float = 3.5, dy:Float = 2.5

	Method OnCreate:Int()
		SetUpdateRate 60
		Return 0
	End

	Method OnUpdate:Int()
		x += dx
		y += dy
		If x < 10 Or x > DeviceWidth() - 10 Then dx = -dx
		If y < 10 Or y > DeviceHeight() - 10 Then dy = -dy
		Return 0
	End

	Method OnRender:Int()
		Cls 20, 24, 40
		SetColor 255, 200, 60
		DrawCircle x, y, 10
		Return 0
	End
End

Function Main:Int()
	New Bounce
	Return 0
End
