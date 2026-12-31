REBOL [
    Title: "Desk clock"
    Date:  1-May-2024
    Purpose: "Shows the time in a small window"
]

view layout [
    backcolor black
    face: banner 160x40 rate 1 effect [gradient 0x1 0.0.120 0.0.40]
        feel [engage: func [f a e] [set-face face now/time]]
    across
    button "Date" [alert form now/date]
    button "Quit" [quit]
]
