(* A pedestrian crossing: green on request, never too soon *)
TYPE E_Phase : (CarsGo, CarsWarn, PeopleGo, PeopleWarn); END_TYPE

FUNCTION_BLOCK FB_Crossing
VAR_INPUT
    bButton   : BOOL;
    tMinGreen : TIME := T#15S;
END_VAR
VAR_OUTPUT
    bCarRed, bCarYellow, bCarGreen, bWalk : BOOL;
END_VAR
VAR
    ePhase   : E_Phase := E_Phase.CarsGo;
    fbTimer  : TON;
    bWaiting : BOOL;
END_VAR

IF bButton THEN bWaiting := TRUE; END_IF;

CASE ePhase OF
    E_Phase.CarsGo:
        fbTimer(IN := TRUE, PT := tMinGreen);
        IF fbTimer.Q AND bWaiting THEN ePhase := E_Phase.CarsWarn; fbTimer(IN := FALSE); END_IF;
    E_Phase.CarsWarn:
        fbTimer(IN := TRUE, PT := T#3S);
        IF fbTimer.Q THEN ePhase := E_Phase.PeopleGo; bWaiting := FALSE; fbTimer(IN := FALSE); END_IF;
    E_Phase.PeopleGo:
        fbTimer(IN := TRUE, PT := T#10S);
        IF fbTimer.Q THEN ePhase := E_Phase.PeopleWarn; fbTimer(IN := FALSE); END_IF;
    E_Phase.PeopleWarn:
        fbTimer(IN := TRUE, PT := T#4S);
        IF fbTimer.Q THEN ePhase := E_Phase.CarsGo; fbTimer(IN := FALSE); END_IF;
END_CASE;

bCarGreen  := ePhase = E_Phase.CarsGo;
bCarYellow := ePhase = E_Phase.CarsWarn;
bCarRed    := NOT (bCarGreen OR bCarYellow);
bWalk      := ePhase = E_Phase.PeopleGo;
END_FUNCTION_BLOCK
