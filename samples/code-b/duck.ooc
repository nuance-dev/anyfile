import structs/ArrayList

Animal: abstract class {
    name: String
    init: func (=name)
    speak: abstract func -> String
}

Duck: class extends Animal {
    init: super func
    speak: func -> String { "Quack" }
}

Cow: class extends Animal {
    milk := 12
    init: super func
    speak: func -> String { "Moo (#{milk} litres today)" }
}

main: func {
    farm := ArrayList<Animal> new()
    farm add(Duck new("Pond"))
    farm add(Cow new("Clover"))

    for (animal in farm) {
        "%s: %s" printfln(animal name, animal speak())
    }
    farm each(|a| match a {
        case d: Duck => "One of them can fly" println()
    })
}
