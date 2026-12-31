# Log in, buy a book, and see it in the basket.
POST https://shop.example.org/login
Content-Type: application/json
{
  "user": "reader",
  "password": "{{password}}"
}
HTTP 200
[Captures]
token: jsonpath "$.token"
[Asserts]
jsonpath "$.user" == "reader"
duration < 800

POST https://shop.example.org/basket
Authorization: Bearer {{token}}
[Form]
book: 978-0441478125
quantity: 1
HTTP 201

GET https://shop.example.org/basket
Authorization: Bearer {{token}}
[Options]
retry: 3
HTTP 200
[Asserts]
header "Content-Type" contains "json"
jsonpath "$.items" count == 1
jsonpath "$.items[0].title" matches /Left Hand/
