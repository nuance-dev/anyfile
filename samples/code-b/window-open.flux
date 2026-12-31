import "influxdata/influxdb/schema"
import "math"

// Rooms where the temperature fell quickly: is a window open?
data = from(bucket: "home")
    |> range(start: -2h)
    |> filter(fn: (r) => r._measurement == "climate" and r._field == "temperature")
    |> aggregateWindow(every: 5m, fn: mean, createEmpty: false)

data
    |> derivative(unit: 10m, nonNegative: false)
    |> filter(fn: (r) => r._value < -0.8)
    |> group(columns: ["room"])
    |> min()
    |> map(fn: (r) => ({r with message: "${r.room} lost ${string(v: math.abs(x: r._value))} degrees"}))
    |> yield(name: "open")
