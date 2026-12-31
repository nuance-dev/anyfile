// A pendulum with friction: angle and speed over time
clc; clear;

g = 9.81;      // m/s2
L = 1.0;       // m
c = 0.25;      // friction

function dy = pendulum(t, y)
    dy(1) = y(2);
    dy(2) = -(g / L) * sin(y(1)) - c * y(2);
endfunction

t  = 0:0.02:20;
y0 = [%pi / 2; 0];
y  = ode(y0, 0, t, pendulum);

scf(0); clf();
subplot(2, 1, 1);
plot(t, y(1, :) * 180 / %pi, "b");
xtitle("Angle", "seconds", "degrees");
subplot(2, 1, 2);
plot(y(1, :), y(2, :), "r");
xtitle("Phase portrait", "angle", "speed");
