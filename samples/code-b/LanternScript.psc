Scriptname LanternScript extends ObjectReference
{Lights when someone comes near after dark}

GlobalVariable Property GameHour Auto
Light Property Glow Auto
Float Property OnHour = 19.0 Auto
Float Property OffHour = 6.0 Auto

ObjectReference lit

Bool Function IsNight()
    Float hour = GameHour.GetValue()
    Return hour >= OnHour || hour < OffHour
EndFunction

Event OnTriggerEnter(ObjectReference akActionRef)
    If akActionRef == Game.GetPlayer() && !lit && IsNight()
        lit = PlaceAtMe(Glow)
        Debug.Notification("The lantern flickers to life.")
    EndIf
EndEvent

Event OnTriggerLeave(ObjectReference akActionRef)
    If lit
        lit.Delete()
        lit = None
    EndIf
EndEvent
