#include <a_samp>

#define COLOR_GOLD 0xFFD700FF
#define MAX_LAPS   3

new Float:gStart[4] = {2229.0, -2208.0, 13.5, 45.0};
new gLap[MAX_PLAYERS];

main()
{
    print("Race script loaded");
}

public OnPlayerCommandText(playerid, cmdtext[])
{
    if (!strcmp(cmdtext, "/race", true))
    {
        gLap[playerid] = 0;
        SetPlayerPos(playerid, gStart[0], gStart[1], gStart[2]);
        SetPlayerFacingAngle(playerid, gStart[3]);
        SendClientMessage(playerid, COLOR_GOLD, "Three laps. Good luck!");
        return 1;
    }
    return 0;
}

forward OnLap(playerid);
public OnLap(playerid)
{
    new text[64];
    format(text, sizeof(text), "Lap %d of %d", ++gLap[playerid], MAX_LAPS);
    GameTextForPlayer(playerid, text, 3000, 3);
}
