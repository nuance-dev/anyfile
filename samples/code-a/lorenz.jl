#!/usr/bin/env julia
# The butterfly of Lorenz, step by step.
using Printf

struct Lorenz{T<:Real}
    σ::T
    ρ::T
    β::T
end

Lorenz() = Lorenz(10.0, 28.0, 8 / 3)

(l::Lorenz)((x, y, z)) = [l.σ * (y - x), x * (l.ρ - z) - y, x * y - l.β * z]

"One step of Runge and Kutta."
function rk4(f, u, h)
    k₁ = f(u)
    k₂ = f(u .+ h / 2 .* k₁)
    k₃ = f(u .+ h / 2 .* k₂)
    k₄ = f(u .+ h .* k₃)
    @. u + h / 6 * (k₁ + 2k₂ + 2k₃ + k₄)
end

function trace(system; start = [1.0, 1.0, 1.0], h = 0.01, steps = 5_000)
    path = [start]
    for _ in 1:steps
        push!(path, rk4(system, path[end], h))
    end
    reduce(hcat, path)
end

path = trace(Lorenz())
@printf "x runs from %.2f to %.2f\n" extrema(path[1, :])...

for row in eachrow(path[:, 1:10:200])
    println(join("▁▂▃▄▅▆▇█"[nextind("▁▂▃▄▅▆▇█", 0, clamp(round(Int, (v + 30) / 10) + 1, 1, 8))] for v in row))
end
