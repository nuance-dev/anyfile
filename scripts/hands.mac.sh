#!/bin/bash
# What a hand does, on a Mac. Pictures go to shots/, the answers to the log.
mv app/Muestro.app /Applications/; A=/Applications/Muestro.app; v() { /usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' $A/Contents/Info.plist; }
shot() { screencapture -x "shots/$1.png"; }
ev() { osascript -e "tell application \"System Events\" to $1"; }
place() { read -r X Y W H <<< "$(ev 'tell process "muestro" to get {position, size} of window 1' | tr -d ',')"; CX=$((X+W/2)); }
cat > tap.swift <<'S'
import CoreGraphics; import Foundation
let a = CommandLine.arguments, p = CGPoint(x: Double(a[1])!, y: Double(a[2])!), n = a.count > 3 ? Int(a[3])! : 1
func go(_ t: CGEventType, _ q: CGPoint, _ c: Int = 1) { let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: q, mouseButton: .left)!; e.setIntegerValueField(.mouseEventClickState, value: Int64(c)); e.post(tap: .cghidEventTap); usleep(60000) }
go(.mouseMoved, CGPoint(x: p.x + 2, y: p.y + 2)); go(.mouseMoved, p); usleep(300000); for i in 1...n { go(.leftMouseDown, p, i); go(.leftMouseUp, p, i) }
S
swiftc -O tap.swift -o tapper; tap() { ./tapper "$@"; }
node -e 'console.log(Array.from({length:40},(_,r)=>Array.from({length:12},(_,c)=>r?r*100+c:"Column "+(c+1)).join(",")).join("\n"))' > sheet.csv; cp sheet.csv was.csv
open -a $A sheet.csv; sleep 12; place; echo "window $X $Y $W $H"; shot 1-sheet
tap $((X+W/2)) $((Y+H/2)) 2; sleep 1; ev 'keystroke "a" using command down'; ev 'keystroke "424242"'; ev 'key code 36'; sleep 1; shot 2-changed; ev 'keystroke "s" using command down'; sleep 3; shot 3-saved
saved=$(grep -c 424242 sheet.csv); echo "saved in the file: $saved"; diff was.csv sheet.csv | head -6
tap $((X+W/2)) $((Y+H/2)) 2; sleep 1; ev 'keystroke "a" using command down'; ev 'keystroke "777777"'; ev 'key code 36'; sleep 1; ev 'keystroke "w" using command down'; sleep 2; shot 4-leave; ev 'key code 53'; sleep 1; shot 5-stayed
ev 'keystroke "z" using command down'; sleep 1; ev 'keystroke "s" using command down'; sleep 2; echo "after undo and save: 777777 $(grep -c 777777 sheet.csv), 424242 $(grep -c 424242 sheet.csv)"
echo "version before: $(v)"; one=$(pgrep -x muestro); ev 'tell process "muestro" to click menu item "Check for Updates…" of menu "Muestro" of menu bar 1'; sleep 4; place; shot 6-found
tap $CX $((Y+26)); sleep 25; shot 7-updated; echo "version on the disk: $(v)"; tap $CX $((Y+26)); sleep 12; shot 8-restarted; two=$(pgrep -x muestro); echo "restarted: $one -> $two"
cat shots/server.log; [ "$(v)" = 9.9.9 ] && [ "$saved" = 1 ] && [ -n "$two" ] && [ "$one" != "$two" ]
