package shapes

import std.math.*

sealed interface Shape {
    func area(): Float64
}

class Circle <: Shape {
    public Circle(let radius: Float64) {}
    public func area(): Float64 { Float64.PI * radius ** 2.0 }
}

class Rectangle <: Shape {
    public Rectangle(let width!: Float64, let height!: Float64) {}
    public func area(): Float64 { width * height }
}

main(): Int64 {
    let shapes: Array<Shape> = [Circle(1.5), Rectangle(width: 3.0, height: 4.0)]
    for (shape in shapes) {
        let name = match (shape) {
            case _: Circle => "circle"
            case _ => "rectangle"
        }
        println("${name}: ${shape.area()}")
    }
    return 0
}
