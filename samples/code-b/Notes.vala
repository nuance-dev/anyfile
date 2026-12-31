using Gtk;

public class NotesWindow : ApplicationWindow {
    private TextView view;
    private string path = Path.build_filename (Environment.get_user_data_dir (), "notes.txt");

    public NotesWindow (Gtk.Application app) {
        Object (application: app, title: "Notes", default_width: 420, default_height: 520);

        view = new TextView () { wrap_mode = WrapMode.WORD_CHAR, top_margin = 16, left_margin = 16 };
        child = new ScrolledWindow () { child = view };

        try {
            string text;
            FileUtils.get_contents (path, out text);
            view.buffer.text = text;
        } catch (FileError e) {
            message ("Starting with an empty page");
        }
        close_request.connect (() => { save (); return false; });
    }

    private void save () {
        try {
            FileUtils.set_contents (path, view.buffer.text);
        } catch (FileError e) {
            critical ("%s", e.message);
        }
    }
}

int main (string[] args) {
    var app = new Gtk.Application ("org.example.Notes", ApplicationFlags.DEFAULT_FLAGS);
    app.activate.connect (() => new NotesWindow (app).present ());
    return app.run (args);
}
