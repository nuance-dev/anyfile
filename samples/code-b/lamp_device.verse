using { /Fortnite.com/Devices }
using { /Verse.org/Simulation }
using { /UnrealEngine.com/Temporary/Diagnostics }

# Lights the lamps one after another when somebody presses the button
lamp_device := class(creative_device):

    @editable
    Button : button_device = button_device{}

    @editable
    Lamps : []customizable_light_device = array{}

    var Presses : int = 0

    OnBegin<override>()<suspends> : void =
        loop:
            Button.InteractedWithEvent.Await()
            set Presses += 1
            Print("Pressed {Presses} times")
            RunLamps()

    RunLamps()<suspends> : void =
        for (Lamp : Lamps):
            Lamp.TurnOn()
            Sleep(0.25)
        if (Last := Lamps[Lamps.Length - 1]):
            Last.TurnOff()
