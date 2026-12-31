Red [
    Title:  "Finger paint"
    Needs:  'View
]

pen-size: 4
view [
    title "Paint"
    style swatch: base 30x30 [canvas/draw: append canvas/draw reduce ['pen face/color]]
    swatch red swatch leaf swatch sky swatch black
    slider 120x24 10% [pen-size: to integer! 1 + (face/data * 20)]
    button "Clear" [canvas/draw: copy [line-width 4 pen black line]]
    return
    canvas: base white 480x320 all-over draw [line-width 4 pen black line]
        on-down [append canvas/draw compose [line-width (pen-size) line (event/offset)]]
        on-over [if event/down? [append canvas/draw event/offset]]
]
