let
    // Every CSV in the folder, one below the other
    Source = Folder.Files("C:\Data\Orders"),
    OnlyCsv = Table.SelectRows(Source, each [Extension] = ".csv" and not Text.StartsWith([Name], "~")),
    Read = Table.AddColumn(OnlyCsv, "Data", each
        Table.PromoteHeaders(Csv.Document([Content], [Delimiter = ";", Encoding = 65001]))),
    Combined = Table.Combine(Read[Data]),

    #"Changed types" = Table.TransformColumnTypes(Combined, {
        {"Order date", type date},
        {"Amount", Currency.Type},
        {"Customer", type text}
    }, "en-GB"),

    #"Added month" = Table.AddColumn(#"Changed types", "Month", each Date.StartOfMonth([Order date]), type date),
    Totals = Table.Group(#"Added month", {"Month", "Customer"}, {
        {"Total", each List.Sum([Amount]), Currency.Type},
        {"Orders", each Table.RowCount(_), Int64.Type}
    }),
    Sorted = Table.Sort(Totals, {{"Month", Order.Ascending}, {"Total", Order.Descending}})
in
    Sorted
