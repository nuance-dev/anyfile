#!/usr/bin/env wish
# A stopwatch with laps
package require Tk

set start 0
set running 0

proc tick {} {
    global start running time
    if {!$running} return
    set ms [expr {[clock milliseconds] - $start}]
    set time [format "%02d:%02d.%d" [expr {$ms / 60000}] [expr {$ms / 1000 % 60}] [expr {$ms / 100 % 10}]]
    after 50 tick
}

proc toggle {} {
    global start running
    set running [expr {!$running}]
    if {$running} {
        set start [clock milliseconds]
        tick
    }
}

set time "00:00.0"
label  .time -textvariable time -font {Helvetica 48}
button .go   -text "Start / Stop" -command toggle
button .lap  -text "Lap" -command {.laps insert end $time}
listbox .laps -height 6

grid .time -columnspan 2 -padx 20 -pady 10
grid .go .lap -sticky ew
grid .laps -columnspan 2 -sticky ew
