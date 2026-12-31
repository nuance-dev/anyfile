[indent=4]

uses
    Gtk

class Greeter : Window
    prop name_entry : Entry

    init
        title = "Greeter"
        default_width = 260
        destroy.connect(Gtk.main_quit)

        name_entry = new Entry()
        name_entry.placeholder_text = "Your name"
        name_entry.activate.connect(greet)
        add(name_entry)

    def greet()
        var who = name_entry.text
        if who == ""
            who = "nobody"
        title = @"Hello, $who"

init
    Gtk.init(ref args)
    var window = new Greeter()
    window.show_all()
    Gtk.main()
