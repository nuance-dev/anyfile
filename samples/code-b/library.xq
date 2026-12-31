xquery version "3.1";
declare namespace output = "http://www.w3.org/2010/xslt-xquery-serialization";
declare option output:method "html";

declare variable $since as xs:integer external := 1990;

declare function local:stars($n as xs:decimal) as xs:string {
  string-join(for $i in 1 to xs:integer(round($n)) return "★")
};

<html>
  <body>
    <h1>Books since {$since}</h1>
    <ul>{
      for $book in doc("library.xml")//book[@year >= $since]
      let $rating := avg($book/review/@stars)
      where exists($book/review)
      order by $rating descending, $book/title
      return
        <li>
          <b>{data($book/title)}</b> ({string($book/@year)}) {local:stars($rating)}
        </li>
    }</ul>
  </body>
</html>
