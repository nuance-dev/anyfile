#include "fbgfx.bi"
#define PI 3.14159265

Type Wheel
  As Double radius, turn
  Declare Constructor(r As Double)
End Type

Constructor Wheel(r As Double)
  radius = r
End Constructor

Declare Sub Draw_Curve(ByRef big As Wheel, ByRef small As Wheel, ByVal pen As Double)

Sub Draw_Curve(ByRef big As Wheel, ByRef small As Wheel, ByVal pen As Double)
  Dim As Double d = big.radius - small.radius
  For t As Double = 0 To 60 * PI Step .01
    Dim As Double x = d * Cos(t) + pen * Cos(d / small.radius * t)
    Dim As Double y = d * Sin(t) - pen * Sin(d / small.radius * t)
    PSet (320 + x, 240 + y), RGB(255, 120 + 100 * Sin(t), 60)
  Next
End Sub
