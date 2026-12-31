%dw 2.0
import capitalize from dw::core::Strings
output application/json skipNullOn="everywhere"

var rate = 0.21
fun withTax(price: Number): Number = price * (1 + rate)
---
{
  customer: capitalize(payload.customer.name),
  placed: payload.date as Date {format: "dd/MM/yyyy"} as String {format: "yyyy-MM-dd"},
  lines: payload.items
    filter ((item) -> item.quantity > 0)
    map ((item, index) -> {
      number: index + 1,
      sku: upper(item.sku),
      total: withTax(item.price * item.quantity) as String {format: "0.00"}
    }),
  gift: payload.wrap default false
}
