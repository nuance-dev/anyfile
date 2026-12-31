import gleam/int
import gleam/io
import gleam/list
import gleam/result
import gleam/string

/// What can go wrong at the counter.
pub type Refusal {
  SoldOut(item: String)
  NotEnoughMoney(missing: Int)
}

pub type Item {
  Item(name: String, price: Int, left: Int)
}

pub fn buy(shelf: List(Item), name: String, coins: Int) -> Result(Int, Refusal) {
  use item <- result.try(
    shelf
    |> list.find(fn(item) { item.name == name && item.left > 0 })
    |> result.replace_error(SoldOut(name)),
  )
  case coins - item.price {
    change if change >= 0 -> Ok(change)
    short -> Error(NotEnoughMoney(int.absolute_value(short)))
  }
}

pub fn main() {
  let shelf = [Item("bagel", 120, 3), Item("croissant", 180, 0)]

  case buy(shelf, "bagel", 200) {
    Ok(change) -> io.println("Your change: " <> int.to_string(change))
    Error(SoldOut(item)) -> io.println("No more " <> string.uppercase(item))
    Error(NotEnoughMoney(n)) -> io.println(int.to_string(n) <> " short")
  }
}
