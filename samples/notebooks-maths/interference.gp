# Two waves meeting, seen from the side and from above
set terminal pngcairo size 900,560
set title "Beats: two notes a little apart"
set xlabel "Time (s)"
set ylabel "Pressure"
set grid
set samples 800
set key top right
f1 = 5.0
f2 = 5.6
env(t) = 2*cos(pi*(f2 - f1)*t)
wave(t) = sin(2*pi*f1*t) + sin(2*pi*f2*t)
set xrange [0:5]
set yrange [-3:3]
plot wave(x) title "both notes" lw 1.5 lc rgb "#0060ad", \
     env(x) title "what you hear" lw 2 lc rgb "#dd181f", \
     -env(x) notitle lw 2 lc rgb "#dd181f"

reset
set title "Drops in a pond"
set view 50, 30
set pm3d
set isosamples 70
unset key
r(x, y) = sqrt(x**2 + y**2) + 0.01
splot [-12:12][-12:12] sin(r(x - 4, y))/sqrt(r(x - 4, y)) + sin(r(x + 4, y))/sqrt(r(x + 4, y)) with pm3d
