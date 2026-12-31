#pragma TextEncoding = "UTF-8"
#pragma rtGlobals = 3		// strict wave access

Menu "Macros"
	"Smooth top trace...", SmoothTopTrace()
End

// Adds a smoothed copy of the first trace in the top graph.
Function SmoothTopTrace()
	Variable points = 11
	Prompt points, "Points to average"
	DoPrompt "Smooth", points
	if (V_Flag)
		return -1
	endif

	String name = StringFromList(0, TraceNameList("", ";", 1))
	Wave/Z w = TraceNameToWaveRef("", name)
	if (!WaveExists(w))
		Abort "There is no trace to smooth."
	endif

	Duplicate/O w, $(NameOfWave(w) + "_smooth")/WAVE=s
	Smooth/B points, s
	AppendToGraph s
	ModifyGraph rgb($NameOfWave(s)) = (0, 0, 65535), lsize = 2
End
