"""People who know each other."""

import random;

node Person {
    has name: str;
    has met: bool = False;
}

edge Knows {
    has since: int = 2020;
}

walker Greeter {
    has count: int = 0;

    can start with `root entry {
        visit [-->];
    }

    can greet with Person entry {
        if here.met { return; }
        here.met = True;
        self.count += 1;
        print(f"Hello, {here.name}!");
        visit [->:Knows:since > 2010:->];
    }
}

with entry {
    ada = root ++> Person(name="Ada");
    ada[0] +>:Knows(since=2015):+> Person(name="Grace");
    ada[0] +>:Knows(since=2001):+> Person(name="Alan");
    w = root spawn Greeter();
    print("Met", w.count, "people");
}
