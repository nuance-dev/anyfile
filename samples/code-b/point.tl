-- Lua with types
local record Point
   x: number
   y: number
   metamethod __add: function(Point, Point): Point
end

local mt: metatable<Point> = {
   __add = function(a: Point, b: Point): Point
      return setmetatable({ x = a.x + b.x, y = a.y + b.y }, mt)
   end,
}

function Point.new(x: number, y: number): Point
   return setmetatable({ x = x, y = y }, mt)
end

local type Shape = {Point}

local function centre(shape: Shape): Point
   local sum = Point.new(0, 0)
   for _, p in ipairs(shape) do
      sum = sum + p
   end
   return Point.new(sum.x / #shape, sum.y / #shape)
end

local c = centre({ Point.new(0, 0), Point.new(4, 0), Point.new(4, 4), Point.new(0, 4) })
print(("%g, %g"):format(c.x, c.y))
