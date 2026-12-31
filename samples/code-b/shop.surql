DEFINE TABLE person SCHEMAFULL;
DEFINE FIELD name  ON person TYPE string ASSERT string::len($value) > 1;
DEFINE FIELD email ON person TYPE string ASSERT string::is::email($value);
DEFINE INDEX email ON person FIELDS email UNIQUE;

CREATE person:one SET name = "First visitor", email = "one@example.org";
CREATE product:tea SET name = "Green tea", price = 4.50dec, tags = ["drink", "warm"];

-- People and what they bought are joined by an edge
RELATE person:one->bought->product:tea SET at = time::now(), quantity = 2;

SELECT
    name,
    ->bought->product.name AS products,
    math::sum(->bought.quantity) AS items
FROM person
WHERE count(->bought) > 0
FETCH products;

LET $also = SELECT VALUE <-bought<-person->bought->product FROM ONLY product:tea;
RETURN array::distinct(array::flatten($also));
