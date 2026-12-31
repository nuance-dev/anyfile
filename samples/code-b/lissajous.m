function [x, y] = lissajous(a, b, delta, n)
%LISSAJOUS  Points on a Lissajous curve.
%   [X, Y] = LISSAJOUS(A, B, DELTA, N) returns N points of the curve
%   x = sin(A t + DELTA), y = sin(B t).

if nargin < 4
    n = 1000;
end

t = linspace(0, 2*pi, n);
x = sin(a*t + delta);
y = sin(b*t);

if nargout == 0
    plot(x, y, 'LineWidth', 1.5)
    axis equal off
    title(sprintf('%d : %d', a, b))
end
end
