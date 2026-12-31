#!/bin/ksh93
# Watches free space and writes a line when it gets low
typeset -i limit=${1:-90} every=60
typeset -A warned

function used {
    typeset fs size taken free percent mount
    df -kP | while read -r fs size taken free percent mount; do
        [[ $fs == /dev/* ]] && print -r -- "${percent%\%}" "$mount"
    done
}

trap 'print "stopped"; exit 0' INT TERM

while :; do
    used | while read -r percent mount; do
        if (( percent >= limit )) && [[ -z ${warned[$mount]} ]]; then
            printf '%(%Y-%m-%d %H:%M)T %s is %d%% full\n' now "$mount" percent
            warned[$mount]=1
        elif (( percent < limit )); then
            unset "warned[$mount]"
        fi
    done
    sleep $every
done
