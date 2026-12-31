#include common_scripts\utility;
#include maps\mp\_utility;

init()
{
    level.round = 0;
    level thread onPlayerConnect();
    level thread runRounds();
}

onPlayerConnect()
{
    for (;;)
    {
        level waittill("connected", player);
        player iPrintLnBold("Welcome, ^2" + player.name);
        player thread onPlayerSpawned();
    }
}

onPlayerSpawned()
{
    self endon("disconnect");
    for (;;)
    {
        self waittill("spawned_player");
        self giveWeapon("m1911_mp");
        self setMoveSpeedScale(1.1);
    }
}

runRounds()
{
    while (true)
    {
        level.round++;
        enemies = 6 + level.round * 2;
        iPrintLn("Round ^1" + level.round);
        for (i = 0; i < enemies; i++)
            wait randomFloatRange(0.5, 2.0);
        level notify("round_over");
        wait 10;
    }
}
