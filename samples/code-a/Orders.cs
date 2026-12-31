using System;
using System.Collections.Generic;
using System.Linq;

namespace CoffeeShop;

public enum Size { Small, Medium, Large }

public record Drink(string Name, decimal Price, Size Size = Size.Medium)
{
    public decimal Total => Size switch
    {
        Size.Small => Price * 0.8m,
        Size.Large => Price * 1.25m,
        _ => Price,
    };
}

public static class Program
{
    private static readonly List<Drink> Orders = new()
    {
        new("Flat white", 3.60m),
        new("Espresso", 2.20m, Size.Small),
        new("Flat white", 3.60m, Size.Large),
        new("Cold brew", 4.10m),
    };

    public static void Main()
    {
        var best = from drink in Orders
                   group drink by drink.Name into sold
                   orderby sold.Sum(d => d.Total) descending
                   select new { Name = sold.Key, Count = sold.Count(), Sum = sold.Sum(d => d.Total) };

        foreach (var line in best)
            Console.WriteLine($"{line.Name,-12} {line.Count,3} {line.Sum,8:C}");

        Console.WriteLine($"Together {Orders.Sum(d => d.Total):C}");
    }
}
