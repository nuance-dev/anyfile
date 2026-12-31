; Birds that know what they can do
Bird = Origin mimic do(
  initialize = method(name:, @name = name)
  fly = method("#{name} flies away" println)
)

Penguin = Bird mimic do(
  fly = method("#{name} looks at the sky" println)
  swim = method("#{name} dives" println)
)

birds = [Bird mimic(name: "Robin"), Penguin mimic(name: "Pingu")]

birds each(bird,
  bird fly
  if(bird cell?(:swim), bird swim)
)

fact = method(n, if(n < 2, 1, n * fact(n - 1)))
(1..10) map(n, fact(n)) println

cell(:unless-tired) = macro(
  call resendToMethod(:if)
)
