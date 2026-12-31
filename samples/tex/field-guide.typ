#set page(paper: "a5", margin: (x: 18mm, y: 20mm), numbering: "1", fill: rgb("fbf9f4"))
#set text(font: "Libertinus Serif", size: 10.5pt, fill: rgb("20262c"))
#set par(justify: true, leading: 0.68em)
#set heading(numbering: "1.")
#show heading: it => block(above: 1.5em, below: .8em, text(fill: rgb("1c5d6e"), it))
#let sea = rgb("1c5d6e")
#set math.equation(numbering: "(1)")

#align(center)[
  #v(4mm)
  #text(26pt, weight: "bold", fill: sea)[A field guide to swings]
  #v(-3mm)
  #text(11pt, style: "italic")[What a weight on a thread can tell you]
  #v(3mm)
  #box(width: 100%, height: 62mm, clip: true, radius: 4pt, fill: gradient.linear(rgb("dcebec"), rgb("f6ead2"), angle: 90deg))[
    #for i in range(-8, 9) {
      let a = i * 5deg
      place(top + left, line(start: (56mm, 0mm), end: (56mm + 50mm * calc.sin(a), 50mm * calc.cos(a)), stroke: .5pt + sea.transparentize(calc.abs(80% - calc.abs(i) * 6%))))
      place(top + center, dx: 50mm * calc.sin(a), dy: 50mm * calc.cos(a) - 2.4mm, circle(radius: 2.4mm, fill: sea.transparentize(calc.abs(72% - calc.abs(i) * 8%))))
    }
  ]
]

= The rule of thumb
For a small swing the time there and back depends on the length alone:
$ T_0 = 2 pi sqrt(ell / g) $ <small>
A thread of one metre takes two seconds. Four metres take four.

= When the swing is wide
The exact time is an integral, and @small is only its first term:
$ T = 4 sqrt(ell / g) integral_0^(pi\/2) (dif phi) / sqrt(1 - k^2 sin^2 phi), quad k = sin theta_0 / 2 $

#figure(
  table(
    columns: (1fr, 1fr, 1fr), align: right, stroke: none, inset: 6pt,
    table.hline(stroke: 1pt + sea),
    [*Widest angle*], [*Longer by*], [*Late in a day*],
    table.hline(stroke: .5pt + sea),
    ..for (a, p, d) in ((2, "0.008 %", "6.6 s"), (10, "0.19 %", "164 s"), (45, "4.0 %", "55 min"), (90, "18 %", "3.7 h")) { ([#a°], p, d) },
    table.hline(stroke: 1pt + sea),
  ),
  caption: [A wide swing takes longer.],
)

= Try it
+ Tie a key to a thread as long as your arm.
+ Let it go from a hand's width, and count ten swings.
+ Let it go from twice as far. Count again. #footnote[Most people cannot tell the two apart. That is the point.]

#block(fill: sea.lighten(88%), inset: 10pt, radius: 4pt, width: 100%)[
  *To take home.* A change of length by one part in a thousand moves a clock by 43 seconds a day.
]
