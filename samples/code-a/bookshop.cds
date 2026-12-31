namespace sap.capire.bookshop;
using { Currency, managed, sap } from '@sap/cds/common';

entity Books : managed {
  key ID   : Integer;
  title    : localized String(111) @mandatory;
  author   : Association to Authors;
  stock    : Integer;
  price    : Decimal(9,2);
  currency : Currency;
}

entity Authors : managed {
  key ID : Integer;
  name   : String(111);
  books  : Association to many Books on books.author = $self;
}

service CatalogService @(path: '/browse') {
  @readonly entity ListOfBooks as projection on Books {
    *, author.name as author
  } excluding { createdBy, modifiedBy };

  @requires: 'authenticated-user'
  action submitOrder(book : Books:ID, quantity : Integer);
}
