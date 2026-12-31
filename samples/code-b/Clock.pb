EnableExplicit

; An analogue clock in a window
Procedure DrawHand(angle.f, length.i, color.i)
  LineXY(150, 150, 150 + length * Sin(Radian(angle)), 150 - length * Cos(Radian(angle)), color)
EndProcedure

Procedure DrawClock()
  Protected now = Date()
  If StartDrawing(CanvasOutput(0))
    Box(0, 0, 300, 300, RGB(250, 250, 247))
    Circle(150, 150, 140, RGB(230, 230, 225))
    DrawHand(Hour(now) * 30 + Minute(now) / 2, 80, RGB(20, 20, 20))
    DrawHand(Minute(now) * 6, 115, RGB(20, 20, 20))
    DrawHand(Second(now) * 6, 125, RGB(210, 40, 30))
    StopDrawing()
  EndIf
EndProcedure

If OpenWindow(0, 0, 0, 300, 300, "Clock", #PB_Window_SystemMenu | #PB_Window_ScreenCentered)
  CanvasGadget(0, 0, 0, 300, 300)
  AddWindowTimer(0, 1, 1000)
  DrawClock()
  Repeat
    Select WaitWindowEvent()
      Case #PB_Event_Timer : DrawClock()
      Case #PB_Event_CloseWindow : Break
    EndSelect
  ForEver
EndIf
