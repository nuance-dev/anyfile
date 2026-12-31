#!/bin/bash
# What a hand does, on Linux. Pictures go to shots/, the answers to the log.
app="$PWD/app/Muestro.AppImage"; chmod +x "$app"; old=$(sha256sum < "$app"); new=$(sha256sum < srv/new)
shot() { import -window root "shots/$1.png"; }
place() { W=$(xdotool search --onlyvisible --class muestro | tail -1); eval "$(xdotool getwindowgeometry --shell "$W")"; CX=$((X+WIDTH/2)); }
tap() { xdotool mousemove "$1" "$2"; sleep .4; xdotool mousemove_relative 1 1; sleep .4; xdotool click "${3:-1}"; }
"$app" & sleep 15; place; tap $CX $((Y+HEIGHT-34)); sleep 4; shot 1-found; tap $CX $((Y+26)); sleep 25; shot 2-updated
now=$(sha256sum < "$app"); echo "replaced by the new one: $([ "$now" = "$new" ] && echo yes || echo NO), was another before: $([ "$old" != "$new" ] && echo yes)"
one=$(pgrep -f 'usr/bin/muestro' | head -1); tap $CX $((Y+26)); sleep 15; shot 3-restarted; two=$(pgrep -f 'usr/bin/muestro' | head -1); echo "restarted: $one -> $two"
[ "$now" = "$new" ] && [ -n "$two" ] && [ "$one" != "$two" ]
