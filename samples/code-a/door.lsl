// A door that opens when touched and closes by itself.
float   OPEN_ANGLE = 90.0;
float   WAIT       = 10.0;
integer isOpen     = FALSE;

swing(float degrees)
{
    rotation turn = llEuler2Rot(<0.0, 0.0, degrees * DEG_TO_RAD>);
    llSetLocalRot(turn * llGetLocalRot());
    llPlaySound("door-creak", 0.6);
    isOpen = !isOpen;
}

default
{
    state_entry()
    {
        llSetText("Touch to open", <1.0, 0.9, 0.6>, 0.8);
    }

    touch_start(integer total)
    {
        key visitor = llDetectedKey(0);
        if (isOpen) return;
        if (llSameGroup(visitor))
        {
            swing(OPEN_ANGLE);
            llSetTimerEvent(WAIT);
        }
        else llInstantMessage(visitor, "This is a private house.");
    }

    timer()
    {
        llSetTimerEvent(0.0);
        swing(-OPEN_ANGLE);
    }
}
