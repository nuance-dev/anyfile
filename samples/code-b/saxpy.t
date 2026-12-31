local C = terralib.includec("stdio.h")

-- Makes a version of saxpy for any number type and vector width
local function makeSaxpy(T, width)
    local V = vector(T, width)
    local terra saxpy(n : int, a : T, x : &T, y : &T)
        for i = 0, n, width do
            var vx = @[&V](&x[i])
            var vy = @[&V](&y[i])
            @[&V](&y[i]) = a * vx + vy
        end
    end
    return saxpy
end

local saxpy = makeSaxpy(float, 8)

terra main()
    var x : float[16]
    var y : float[16]
    for i = 0, 16 do
        x[i], y[i] = i, 1
    end
    saxpy(16, 2.0f, x, y)
    for i = 0, 16 do C.printf("%g ", y[i]) end
    C.printf("\n")
    return 0
end

terralib.saveobj("saxpy", { main = main })
