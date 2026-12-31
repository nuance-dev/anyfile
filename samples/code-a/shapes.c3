module shapes;
import std::io, std::math;

struct Circle { double radius; }
struct Square { double side; }

interface Shape { fn double area(); }

fn double Circle.area(&self) => math::PI * self.radius * self.radius;
fn double Square.area(&self) => self.side * self.side;

faultdef TOO_SMALL;

fn double? checked(double size)
{
	if (size <= 0) return TOO_SMALL?;
	return size;
}

fn int main()
{
	Circle c = { .radius = 2.0 };
	Square s = { .side = checked(-1) ?? 3.0 };
	defer io::printn("Done.");

	io::printfn("circle %.2f, square %.2f", c.area(), s.area());
	return 0;
}
