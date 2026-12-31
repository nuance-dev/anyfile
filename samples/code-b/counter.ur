table visits : { Page : string, Count : int }
  PRIMARY KEY Page

fun bump page =
    n <- oneOrNoRows1 (SELECT visits.Count FROM visits WHERE visits.Page = {[page]});
    case n of
        None =>
        dml (INSERT INTO visits (Page, Count) VALUES ({[page]}, 1));
        return 1
      | Some r =>
        dml (UPDATE visits SET Count = Count + 1 WHERE Page = {[page]});
        return (r.Count + 1)

fun main () : transaction page =
    n <- bump "main";
    clicks <- source 0;
    return <xml>
      <head><title>Counter</title></head>
      <body>
        <h1>Visit number {[n]}</h1>
        <button value="Click me" onclick={fn _ =>
            c <- get clicks;
            set clicks (c + 1)}/>
        <dyn signal={c <- signal clicks; return <xml>{[c]} clicks</xml>}/>
      </body>
    </xml>
