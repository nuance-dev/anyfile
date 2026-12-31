-- Puts every screenshot on the desktop into its own folder
tell application "Finder"
	set shelf to (path to pictures folder as text)
	if not (exists folder "Screenshots" of folder shelf) then
		make new folder at folder shelf with properties {name:"Screenshots"}
	end if

	set shots to every file of desktop whose name starts with "Screenshot"
	repeat with shot in shots
		move shot to folder "Screenshots" of folder shelf
	end repeat

	set howMany to count of shots
end tell

if howMany is 0 then
	display notification "Nothing to tidy." with title "Desktop"
else
	display notification "Moved " & howMany & " screenshots." with title "Desktop"
end if
