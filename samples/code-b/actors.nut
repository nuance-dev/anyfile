// A few animals and a queue of sounds
class Animal {
    name = null;
    constructor(name) { this.name = name; }
    function speak() { return "..."; }
    function _tostring() { return name + " says " + speak(); }
}

class Dog extends Animal {
    function speak() { return "woof"; }
}

class Parrot extends Animal {
    words = null;
    constructor(name, ...) {
        base.constructor(name);
        words = vargv;
    }
    function speak() { return words[rand() % words.len()]; }
}

local zoo = [Dog("Rex"), Parrot("Kiwi", "hello", "biscuit", "who is there")];

foreach (i, animal in zoo) {
    local line = animal.tostring();
    print(format("%d. %s\n", i + 1, line));
}

local loud = @(s) s.toupper();
print(loud("quiet please") + "\n");
