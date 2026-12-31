component Counter {
  property step : Number = 1

  state count : Number = 0

  style base {
    display: grid;
    gap: 12px;
    font-family: sans-serif;
  }

  fun increment : Promise(Void) {
    next { count: count + step }
  }

  fun render : Html {
    <div::base>
      <strong>"Count: #{count}"</strong>
      <button onClick={increment}>"Add #{step}"</button>
    </div>
  }
}
