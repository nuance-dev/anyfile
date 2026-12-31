struct Vector {
    static fn new(x = 0, y = 0) {
        local v = {x = x, y = y};
        return setmetatable(v, Vector);
    }

    method length() {
        return math.sqrt(self.x ^ 2 + self.y ^ 2);
    }

    method add(other) {
        self.x += other.x;
        self.y += other.y;
        return self;
    }
}

local place = Vector::new(3, 4);
for i = 1, 3 {
    if i == 2 { continue; }
    place::add(Vector::new(i, i));
}
print(place::length());
