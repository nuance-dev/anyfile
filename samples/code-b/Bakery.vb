Imports System.Linq

Module Bakery
    Public Structure Loaf
        Public Property Name As String
        Public Property Price As Decimal
        Public Property BakedAt As Date
    End Structure

    Private ReadOnly Shelf As New List(Of Loaf) From {
        New Loaf With {.Name = "Rye", .Price = 4.2D, .BakedAt = #5/1/2024 6:00:00 AM#},
        New Loaf With {.Name = "Sourdough", .Price = 5.5D, .BakedAt = #5/1/2024 7:30:00 AM#},
        New Loaf With {.Name = "Baguette", .Price = 1.8D, .BakedAt = #5/1/2024 8:15:00 AM#}
    }

    Sub Main()
        Dim fresh = From loaf In Shelf
                    Where loaf.BakedAt.Hour >= 7
                    Order By loaf.Price Descending
                    Select loaf

        For Each loaf In fresh
            Console.WriteLine($"{loaf.Name,-12} {loaf.Price,6:C}")
        Next
        Console.WriteLine($"All of them: {Shelf.Sum(Function(l) l.Price):C}")
    End Sub
End Module
