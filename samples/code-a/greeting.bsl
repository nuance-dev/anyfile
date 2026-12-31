// Says hello to every customer in the catalogue.
&AtServer
Procedure GreetCustomers()
	Query = New Query;
	Query.Text =
	"SELECT
	|	Customers.Description AS Name
	|FROM
	|	Catalog.Customers AS Customers
	|WHERE
	|	NOT Customers.DeletionMark";

	Selection = Query.Execute().Select();
	While Selection.Next() Do
		Message("Hello, " + Selection.Name + "!");
	EndDo;
EndProcedure
