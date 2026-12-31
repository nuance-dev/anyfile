#Requires AutoHotkey v2.0
; Win + arrow in quarters, and a few abbreviations.

#Numpad7::Snap(0, 0)
#Numpad9::Snap(1, 0)
#Numpad1::Snap(0, 1)
#Numpad3::Snap(1, 1)

Snap(col, row) {
    MonitorGetWorkArea(, &left, &top, &right, &bottom)
    w := (right - left) // 2
    h := (bottom - top) // 2
    WinMove(left + col * w, top + row * h, w, h, "A")
}

::brb::be right back
::shrug::¯\_(ツ)_/¯

^!t:: {
    Send(FormatTime(, "yyyy-MM-dd HH:mm"))
    ToolTip("Typed the time")
    SetTimer(() => ToolTip(), -1000)
}
