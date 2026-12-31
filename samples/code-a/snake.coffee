# Snake, on a canvas
SIZE = 20
canvas = document.querySelector 'canvas'
pen = canvas.getContext '2d'

class Snake
  constructor: ->
    @body = [[10, 10], [9, 10], [8, 10]]
    @heading = [1, 0]
    @alive = yes

  step: (food) ->
    [[x, y]] = @body
    head = [(x + @heading[0] + SIZE) % SIZE, (y + @heading[1] + SIZE) % SIZE]
    @alive = no if @body.some (part) -> "#{part}" is "#{head}"
    @body.unshift head
    ate = "#{head}" is "#{food}"
    @body.pop() unless ate
    ate

random = -> Math.floor Math.random() * SIZE

snake = new Snake
food = [random(), random()]

keys = ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]
addEventListener 'keydown', ({key}) -> snake.heading = keys[key] if key of keys

timer = setInterval ->
  food = [random(), random()] if snake.step food
  pen.clearRect 0, 0, canvas.width, canvas.height
  pen.fillRect x * 16, y * 16, 15, 15 for [x, y] in [snake.body..., food]
  clearInterval timer unless snake.alive
, 120
