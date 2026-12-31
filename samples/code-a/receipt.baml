class Item {
  name string
  price float @description("in the currency of the receipt")
}

class Receipt {
  shop string
  date string?
  items Item[]
  total float @assert(positive, {{ this > 0 }})
}

client<llm> Fast {
  provider openai
  options {
    model "gpt-4o-mini"
    api_key env.OPENAI_API_KEY
  }
}

function ReadReceipt(photo: image) -> Receipt {
  client Fast
  prompt #"
    {{ _.role("user") }}
    Read this receipt.
    {{ photo }}
    {{ ctx.output_format }}
  "#
}
