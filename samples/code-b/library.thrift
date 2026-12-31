namespace py library
namespace java org.example.library

typedef string Isbn

enum Condition {
  NEW = 1,
  GOOD = 2,
  WORN = 3
}

struct Book {
  1: required Isbn isbn,
  2: required string title,
  3: optional i32 year,
  4: list<string> subjects = [],
  5: Condition condition = Condition.GOOD
}

exception NotOnTheShelf {
  1: Isbn isbn,
  2: string message
}

service Library {
  Book find(1: Isbn isbn) throws (1: NotOnTheShelf missing),
  list<Book> search(1: string words, 2: i32 limit = 20),
  oneway void returned(1: Isbn isbn)
}
