/// A book on the shelf
Class Library.Book Extends (%Persistent, %JSON.Adaptor)
{

Property Title As %String(MAXLEN = 200) [ Required ];

Property Pages As %Integer(MINVAL = 1);

Property Added As %Date [ InitialExpression = {+$Horolog} ];

Index TitleIndex On Title;

ClassMethod AddMany(count As %Integer = 10) As %Status
{
    Set sc = $$$OK
    For i = 1:1:count {
        Set book = ..%New()
        Set book.Title = "Volume "_i
        Set book.Pages = $Random(400) + 50
        Set sc = book.%Save()
        Quit:$$$ISERR(sc)
    }
    Quit sc
}

Query Longest() As %SQLQuery
{
    SELECT TOP 5 Title, Pages FROM Library.Book ORDER BY Pages DESC
}

}
