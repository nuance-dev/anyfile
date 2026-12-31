-- Birds that follow three rules and look like a flock.
local Bird = {}
Bird.__index = Bird

local flock = {}
local W, H = 960, 600

function Bird.new()
  local angle = math.random() * 2 * math.pi
  return setmetatable({
    x = math.random(W), y = math.random(H),
    dx = math.cos(angle) * 80, dy = math.sin(angle) * 80,
  }, Bird)
end

function Bird:neighbours(radius)
  return coroutine.wrap(function()
    for _, other in ipairs(flock) do
      local d = (other.x - self.x) ^ 2 + (other.y - self.y) ^ 2
      if other ~= self and d < radius * radius then
        coroutine.yield(other, math.sqrt(d))
      end
    end
  end)
end

function Bird:update(dt)
  local n, cx, cy, vx, vy, ax, ay = 0, 0, 0, 0, 0, 0, 0
  for other, d in self:neighbours(70) do
    n = n + 1
    cx, cy = cx + other.x, cy + other.y        -- stay together
    vx, vy = vx + other.dx, vy + other.dy      -- go the same way
    if d < 24 then                             -- but not too close
      ax, ay = ax + self.x - other.x, ay + self.y - other.y
    end
  end
  if n > 0 then
    self.dx = self.dx + (cx / n - self.x) * 0.02 + (vx / n - self.dx) * 0.05 + ax * 0.3
    self.dy = self.dy + (cy / n - self.y) * 0.02 + (vy / n - self.dy) * 0.05 + ay * 0.3
  end
  self.x = (self.x + self.dx * dt) % W
  self.y = (self.y + self.dy * dt) % H
end

function love.load()
  love.window.setMode(W, H, { msaa = 4 })
  for i = 1, 150 do flock[i] = Bird.new() end
end

function love.update(dt)
  for _, bird in ipairs(flock) do bird:update(dt) end
end

function love.draw()
  love.graphics.setBackgroundColor(0.96, 0.94, 0.90)
  love.graphics.setColor(0.15, 0.18, 0.25)
  for _, b in ipairs(flock) do
    love.graphics.push()
    love.graphics.translate(b.x, b.y)
    love.graphics.rotate(math.atan2(b.dy, b.dx))
    love.graphics.polygon("fill", 9, 0, -5, 4, -3, 0, -5, -4)
    love.graphics.pop()
  end
end
