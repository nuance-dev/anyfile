#import "Basic";
#import "Math";

Entity :: struct {
    name:     string;
    position: Vector3;
    health := 100;

    #as using base: Handle;
}

Handle :: struct { id: u32; }

update :: (using entity: *Entity, dt: float) {
    position.y -= 9.8 * dt;
    if position.y < 0  position.y = 0;
}

make_table :: ($T: Type, $N: int) -> [N] T {
    table: [N] T;
    for * table  it.* = cast(T) (it_index * it_index);
    return table;
}

// Worked out while compiling.
SQUARES :: #run make_table(int, 16);

main :: () {
    entities: [..] Entity;
    defer array_free(entities);

    for 1..3 {
        e := array_add(*entities);
        e.* = .{ name = tprint("crate %", it), position = .{0, xx it, 0} };
    }

    for * entities  update(it, 0.016);
    for entities    print("% is at %\n", it.name, it.position);
    print("%\n", SQUARES);
}
