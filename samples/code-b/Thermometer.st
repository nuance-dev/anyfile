Object subclass: Thermometer [
    | readings |

    <comment: 'I remember temperatures and can say something about them.'>

    Thermometer class >> new [
        ^super new init
    ]

    init [
        <category: 'private'>
        readings := OrderedCollection new
    ]

    read: degrees [
        readings add: degrees.
        degrees > 30 ifTrue: [ Transcript showCr: 'Quite warm!' ]
    ]

    average [
        readings isEmpty ifTrue: [ ^nil ].
        ^(readings inject: 0 into: [ :sum :each | sum + each ]) / readings size
    ]
]

| t |
t := Thermometer new.
#(18 21 24 33) do: [ :each | t read: each ].
Transcript showCr: 'Average: ', t average asFloat printString.
