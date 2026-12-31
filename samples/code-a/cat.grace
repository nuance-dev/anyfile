// Objects without classes, for people who are learning
import "random" as random

type Pet = {
    name -> String
    speak -> Done
}

class catNamed(aName: String) -> Pet {
    def name is public = aName
    var lives := 9

    method speak { print "{name} says miaow" }

    method fallFrom(metres: Number) {
        if (metres > 5) then {
            lives := lives - 1
            print "{name} has {lives} lives left"
        } else {
            print "{name} lands on four feet"
        }
    }
}

def tom = catNamed "Tom"
tom.speak
for (1..3) do { i ->
    tom.fallFrom(i * 3)
}
