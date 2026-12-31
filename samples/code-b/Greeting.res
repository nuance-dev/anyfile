type mood = Happy | Sleepy(int)

let describe = mood =>
  switch mood {
  | Happy => "in good spirits"
  | Sleepy(hours) if hours < 5 => "in need of coffee"
  | Sleepy(_) => "a little slow today"
  }

module Greeting = {
  @react.component
  let make = (~name: string, ~mood: mood=Happy) => {
    let (count, setCount) = React.useState(_ => 0)

    <div className="greeting">
      <h1> {React.string(`Hello, ${name}`)} </h1>
      <p> {React.string(`You are ${describe(mood)}.`)} </p>
      <button onClick={_ => setCount(n => n + 1)}>
        {React.string(`Waved ${Int.toString(count)} times`)}
      </button>
    </div>
  }
}
