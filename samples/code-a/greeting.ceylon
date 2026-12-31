"Greets people, politely or not."
shared class Greeter(shared String name, Boolean polite = true) {
    shared default String greeting
            => if (polite) then "Good evening, ``name``." else "Oi, ``name``!";

    string => greeting;
}

"The program starts here."
shared void run() {
    value names = process.arguments.empty
            then ["Ada", "Grace"]
            else process.arguments;

    for (index -> name in names.indexed) {
        print("``index + 1``. ``Greeter(name, index % 2 == 0)``");
    }

    String|Integer answer = names.size > 1 then names.size else "one";
    switch (answer)
    case (is String) { print("Just one."); }
    case (is Integer) { print("All ``answer`` of them."); }
}
