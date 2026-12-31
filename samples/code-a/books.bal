import ballerina/http;

type Book record {|
    readonly string isbn;
    string title;
    int year;
|};

table<Book> key(isbn) books = table [
    {isbn: "978-0131103627", title: "The C Programming Language", year: 1988},
    {isbn: "978-0262510875", title: "Structure and Interpretation", year: 1996}
];

service /books on new http:Listener(8080) {
    resource function get .(int? since) returns Book[] {
        return from Book book in books
            where since is () || book.year >= since
            order by book.year
            select book;
    }

    resource function post .(@http:Payload Book book) returns http:Created|http:Conflict {
        if books.hasKey(book.isbn) {
            return http:CONFLICT;
        }
        books.add(book);
        return http:CREATED;
    }
}
